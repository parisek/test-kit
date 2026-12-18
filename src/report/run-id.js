// The form of a capture run ID that `createRunId` writes (R6.41): the ISO time of the capture, the process ID and the
// commit. Each ID starts with its time, so the order of the names is the order of time. Pure: the viewer uses it too.
export const CAPTURE_RUN_ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d{1,10}-[a-f0-9]{7,40}$/;
