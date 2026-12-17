// The browser side of the `console` artifact (R6.65): the listeners of one page, from the navigation of the cell to the
// end of the read-only steps. The bounded log is pure (`src/console/collect.js`).
import { createConsoleLog, recordConsoleMessage, recordPageError, recordRequestFailed, consoleRecord } from '../console/collect.js';

export function watchConsole(page) {
  const log = createConsoleLog();
  const onConsole = message => {
    let url = null;
    try { url = message.location()?.url ?? null; } catch { /* A message without a location has no source. */ }
    recordConsoleMessage(log, { type: message.type(), text: message.text(), url });
  };
  const onPageError = error => recordPageError(log, { message: error?.message, stack: error?.stack });
  const onRequestFailed = request => recordRequestFailed(log, { url: request.url(), errorText: request.failure()?.errorText });
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('requestfailed', onRequestFailed);
  let record = null;
  // Ends the window once and returns the record. A later event no longer counts.
  const stop = () => {
    if (record) return record;
    page.off('console', onConsole); page.off('pageerror', onPageError); page.off('requestfailed', onRequestFailed);
    record = consoleRecord(log);
    return record;
  };
  return { stop };
}
