import { stripVTControlCharacters } from "node:util";
import type { buildFindingSummary } from "@forkpoint/agent-lighthouse-report";
function line(text: string): string {
  return stripVTControlCharacters(text).replace(/[\r\n]+/g, " ");
}

export function findingLines({
  access,
  actions,
  sampleLimits,
  evidenceLimits,
  orderNote,
}: ReturnType<typeof buildFindingSummary>): string[] {
  return [
    ...(access ? [access.title, line(access.reason), access.next, ""] : []),
    ...sampleLimits,
    ...evidenceLimits.map(line),
    ...(actions.length
      ? [
          "",
          "Prioritized actions",
          orderNote,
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
