export { buildReportView } from "./view-model";
export type {
  ReportView,
  GroupView,
  CategoryView,
  CoverageView,
  CheckCounts,
  ObsoleteView,
  BuildReportViewOptions,
} from "./view-model";
export { generateScanSummary } from "./summary";
export { hydrateReport } from "./hydrate";
export {
  hydratePortableReport,
  toPortableReport,
} from "@forkpoint/agent-lighthouse-core";
export {
  SECTION_GROUPS,
  SECTION_GROUP_LABELS,
  CATEGORY_ORDER,
} from "./sections";
export type { SectionGroupDef } from "./sections";
export { generateHtmlReport } from "./html-generator";
export { generateMarkdownSummary } from "./markdown-generator";

export { formatPageScope, formatAuditScope } from "./page-scope";
export type {
  PageScopeView,
  AuditScopeView,
  AssessmentView,
} from "./page-scope";

export { formatBrowserAssessment } from "./browser-assessment";
export {
  describeScanAccess,
  evidenceLimitLines,
  FIX_ORDER_NOTE,
  prioritizedActions,
  sampleCoverageLines,
} from "./findings";

export {
  NOTICE_LABELS,
  NOTICE_LINK_LABELS,
  noticeKind,
  noticeText,
  obsoleteTally,
} from "./notices";
