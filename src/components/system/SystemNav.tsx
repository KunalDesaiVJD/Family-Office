import { ROUTES } from "@/config/routes";
import { SectionNav } from "./SectionNav";

/** Shared sub-navigation for the System screens. */
export function SystemNav() {
  return (
    <SectionNav
      title="System"
      items={[
        { href: ROUTES.adminSettings, label: "Profile, users and flags" },
        { href: ROUTES.controlPanel, label: "Permissions and approval rules" },
        { href: ROUTES.angelApi, label: "Angel API and logins" },
        { href: ROUTES.masters.familyMembers, label: "Master Data" },
      ]}
    />
  );
}
