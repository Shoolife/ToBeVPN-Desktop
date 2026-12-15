import type { StringKey } from "./i18n";
import type { MaterialIconName } from "./components/MaterialIcon";

export interface ReleaseHighlight {
  icon: MaterialIconName;
  titleKey: StringKey;
  descriptionKey: StringKey;
}

export interface ReleaseNotesEntry {
  version: string;
  highlights: readonly ReleaseHighlight[];
}

// Keep release copy separate from the dialog layout. "What's new" intentionally
// describes only the currently installed version, without a release archive.
export const CURRENT_RELEASE_NOTES: ReleaseNotesEntry = {
  version: __APP_VERSION__,
  highlights: [
    {
      icon: "autoAwesome",
      titleKey: "whats_new_118_newyear_title",
      descriptionKey: "whats_new_118_newyear_description",
    },
    {
      icon: "palette",
      titleKey: "whats_new_118_parts_title",
      descriptionKey: "whats_new_118_parts_description",
    },
    {
      icon: "dns",
      titleKey: "whats_new_118_servers_title",
      descriptionKey: "whats_new_118_servers_description",
    },
    {
      icon: "security",
      titleKey: "whats_new_118_stable_title",
      descriptionKey: "whats_new_118_stable_description",
    },
    {
      icon: "notifications",
      titleKey: "whats_new_118_traffic_title",
      descriptionKey: "whats_new_118_traffic_description",
    },
    {
      icon: "bugReportOutlined",
      titleKey: "whats_new_118_diagnostics_title",
      descriptionKey: "whats_new_118_diagnostics_description",
    },
    {
      icon: "checkCircle",
      titleKey: "whats_new_118_mac_title",
      descriptionKey: "whats_new_118_mac_description",
    },
  ],
};
