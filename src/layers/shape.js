// Shared reader helpers of the 1.9 capture artifacts. Pure (R4.4).
export { boundedText, isOrigin, isCount, isPlain } from './text.js';

// A stored file whose top-level shape is outside its requirement. The reader refuses the whole file (section 6,
// "New layers"). The message is fixed text, never a stored value.
export class LayerShapeError extends Error {
  constructor(message) { super(message); this.code = 'LAYER_SHAPE'; }
}
