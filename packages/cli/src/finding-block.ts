import { stripVTControlCharacters } from "node:util";
import {
  describeScanAccess,
  evidenceLimitLines,
  FIX_ORDER_NOTE,
  prioritizedActions,
  sampleCoverageLines,
  type ReportView,
} from "@forkpoint/agent-lighthouse-report";

function line(text: string): string {
  return stripVTControlCharacters(text).replace(/[\r\n]+/g, " ");
}

export function findingLines(view: ReportView): string[] {
  const access = describeScanAccess(view.wafProtection);
  const actions = prioritizedActions(view);
  return [
    ...(access ? [access.title, line(access.reason), access.next, ""] : []),
    ...sampleCoverageLines(view),
    ...evidenceLimitLines(view).map(line),
    ...(actions.length
      ? [
          "",
          "Prioritized actions",
          FIX_ORDER_NOTE,
          ...actions.flatMap((action) => [
            `  ${line(action.title)} · ${action.basis}`,
            ...(action.impact ? [`    ${line(action.impact)}`] : []),
            `    ${line(action.guidance)}`,
          ]),
          "",
        ]
      : []),
  ];
}
