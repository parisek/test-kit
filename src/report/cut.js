// An id cut to a length for an answer (R11.2). A cut id ends with an ellipsis, so a reader sees that it will not match
// --target. Pure: the report layer, the query layer and the viewer share it.
export const markCut = (value, length = 200) => typeof value === 'string' && value.length > length ? value.slice(0, length - 1) + '\u2026' : typeof value === 'string' ? value : '';
export const wasCut = (value, length = 200) => typeof value === 'string' && value.length > length;
