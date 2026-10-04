import { FacilityApplication } from "@/features/workspace/sign-in";
export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <FacilityApplication
      demoAvailable={
        process.env.NODE_ENV === "development" &&
        !!process.env.FACILITYOS_WEB_DEMO_ACTORS
      }
    />
  );
}
