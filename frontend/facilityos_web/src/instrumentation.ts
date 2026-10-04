export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NODE_ENV !== "production"
  )
    return;
  const problems: string[] = [];
  if (!process.env.FACILITYOS_WEB_ORIGIN?.startsWith("https://"))
    problems.push("HTTPS FACILITYOS_WEB_ORIGIN required");
  for (const name of [
    "FACILITYOS_WEB_API_URL",
    "FACILITYOS_WEB_PLATFORM_URL",
    "FACILITYOS_WEB_REDIS_URL",
  ])
    if (!process.env[name]) problems.push(`${name} required`);
  if (process.env.FACILITYOS_WEB_DEMO_ACTORS)
    problems.push("Synthetic credentials forbidden in production");
  if (problems.length)
    throw new Error(`FacilityOS startup configuration: ${problems.join("; ")}`);
}
