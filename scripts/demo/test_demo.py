"""Exercise destructive demo cleanup paths without Docker or real accounts."""

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


class DemoLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.script = self.root / "scripts/demo/demo.sh"
        self.script.parent.mkdir(parents=True)
        shutil.copyfile(Path(__file__).with_name("demo.sh"), self.script)
        self.web = self.root / "frontend/facilityos_web"
        self.web.mkdir(parents=True)
        self.private_env = self.web / ".env.local"
        self.private_env.write_text("SENTINEL=preserve-this\n")
        (self.root / "backend/services/facilityos_core").mkdir(parents=True)
        self.bin = self.root / "fake-bin"
        self.bin.mkdir()
        self.env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ['PATH']}",
            "DEMO_TEST_CAPTURE": str(self.root / "selected-ports"),
            "DEMO_TEST_DOCKER_LOG": str(self.root / "docker-calls"),
        }
        for name in ("DEMO_PG_PORT", "DEMO_AMQP_PORT", "DEMO_API_PORT", "DEMO_WEB_PORT"):
            self.env.pop(name, None)
        self.tool("ss", "exit 0")
        self.tool("cargo", 'cp ../../../.demo/ports "$DEMO_TEST_CAPTURE"; exit 17')
        self.tool(
            "docker",
            'printf "%s\\n" "$*" >>"$DEMO_TEST_DOCKER_LOG"\n'
            'case " $* " in *" up "*) exit 42;; '
            '*" down "*) exit "${DEMO_TEST_DOWN_STATUS:-0}";; esac',
        )

    def tool(self, name, body):
        path = self.bin / name
        path.write_text("#!/bin/bash\nset -eu\n" + body + "\n")
        path.chmod(0o700)

    def run_demo(self, action):
        return subprocess.run(
            ["bash", str(self.script), action],
            env=self.env,
            capture_output=True,
            text=True,
            timeout=15,
        )

    def state(self):
        state = self.root / ".demo"
        state.mkdir()
        (state / "owner").write_text(str(self.root) + "\n")
        return state

    def assert_private_env_preserved(self):
        self.assertEqual(self.private_env.read_text(), "SENTINEL=preserve-this\n")

    def test_down_without_state_preserves_private_frontend_environment(self):
        result = self.run_demo("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_private_env_preserved()
        self.assertFalse((self.root / "docker-calls").exists())

    def test_down_refuses_state_owned_by_another_checkout(self):
        state = self.state()
        (state / "owner").write_text("/another/checkout\n")
        result = self.run_demo("down")
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(state.exists())
        self.assert_private_env_preserved()

    def test_build_failure_cleans_only_generated_state(self):
        result = self.run_demo("up")
        self.assertEqual(result.returncode, 17, result.stdout + result.stderr)
        self.assertFalse((self.root / ".demo").exists())
        self.assertFalse((self.root / "docker-calls").exists())
        self.assert_private_env_preserved()

    def test_busy_and_duplicate_ports_are_replaced(self):
        self.tool(
            "ss",
            'case "$*" in *:5545|*:5673|*:8021|*:3005) echo "LISTEN";; esac',
        )
        self.env["DEMO_AMQP_PORT"] = "5545"
        result = self.run_demo("up")
        self.assertEqual(result.returncode, 17, result.stdout + result.stderr)
        self.assertEqual(
            (self.root / "selected-ports").read_text(),
            "PG_PORT=5546\nAMQP_PORT=5547\nAPI_PORT=8022\nWEB_PORT=3006\n",
        )

    def test_partial_compose_failure_is_cleaned_up(self):
        self.tool("cargo", "exit 0")
        result = self.run_demo("up")
        self.assertEqual(result.returncode, 42, result.stdout + result.stderr)
        calls = (self.root / "docker-calls").read_text()
        self.assertIn(" up -d --wait postgres rabbitmq", calls)
        self.assertIn(" down --volumes --remove-orphans", calls)
        self.assertFalse((self.root / ".demo").exists())
        self.assert_private_env_preserved()

    def test_failed_infrastructure_cleanup_preserves_state_for_retry(self):
        self.tool("cargo", "exit 0")
        self.env["DEMO_TEST_DOWN_STATUS"] = "43"
        result = self.run_demo("up")
        self.assertEqual(result.returncode, 42, result.stdout + result.stderr)
        self.assertTrue((self.root / ".demo/compose.env").exists())
        self.env["DEMO_TEST_DOWN_STATUS"] = "0"
        self.assertEqual(self.run_demo("down").returncode, 0)
        self.assertFalse((self.root / ".demo").exists())
        self.assert_private_env_preserved()

    def test_startup_diagnostics_survive_resource_cleanup(self):
        self.tool("cargo", "printf 'synthetic diagnostic' >../../../.demo/api.log; exit 17")
        result = self.run_demo("up")
        self.assertEqual(result.returncode, 17, result.stdout + result.stderr)
        logs = list((self.root / ".cache/demo-failures").glob("*/api.log"))
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0].read_text(), "synthetic diagnostic")
        self.assertEqual(logs[0].stat().st_mode & 0o777, 0o600)
        self.assertFalse((self.root / ".demo").exists())

    def test_stale_pid_does_not_kill_an_unrelated_process(self):
        unrelated = subprocess.Popen(["sleep", "30"])
        self.addCleanup(unrelated.wait)
        self.addCleanup(unrelated.terminate)
        state = self.state()
        # Correct PID, deliberately incorrect process start time.
        (state / "api.pid").write_text(f"{unrelated.pid} impossible-start-time\n")
        result = self.run_demo("down")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIsNone(unrelated.poll())


if __name__ == "__main__":
    unittest.main()
