class RuleViolation(Exception):
    def __init__(self, code: str, status: int = 422):
        self.code = code
        self.status = status
        super().__init__(code)


def require(condition: bool, code: str, status: int = 422) -> None:
    if not condition:
        raise RuleViolation(code, status)
