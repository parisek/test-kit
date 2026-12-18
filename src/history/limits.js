// The largest run.json or report.json that the store viewer index reads (`loadHistoryEvidence`). A larger report gets
// `path: null`, and the history walk of `tests` reads it as a gap (R10.60, R11.32). Its own file, so a module can use the limit
// without the history server.
export const MAX_INDEX_FILE_BYTES = 20 * 1024 * 1024;
