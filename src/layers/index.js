// The capture artifacts of 1.9 (section 6, "New layers"). Each layer is a module with its kind, version, checks, the
// settings that its hash binds, its reader, its comparison and its query answer. A new layer is a new entry here.
import { consoleLayer } from '../console/layer.js';
import { securityLayer } from '../security/layer.js';
import { ariaLayer } from '../aria/layer.js';
import { consentLayer } from '../consent/layer.js';
import { interactionLayer } from '../interaction/layer.js';
import { LAYER_ARTIFACTS } from '../report/catalog.js';

export const LAYERS = Object.freeze({ console: consoleLayer, security: securityLayer, aria: ariaLayer, consent: consentLayer, interaction: interactionLayer });
// The catalog and this registry name the same kinds. A test checks it too.
if (JSON.stringify(Object.keys(LAYERS)) !== JSON.stringify(LAYER_ARTIFACTS)) throw new Error('The layer registry and the catalog differ.');
export const LAYER_KINDS = LAYER_ARTIFACTS;
export const isLayer = kind => Object.hasOwn(LAYERS, kind);
export const layerTool = kind => `test-kit-${kind}`;
export const sidecarPath = (kind, targetId, viewportId) => `${kind}/${targetId}/${viewportId}.json`;
// The stored file of a layer, and the difference sidecar of a report, are each at most 2 MiB.
export const MAX_LAYER_BYTES = 2 * 1024 * 1024;
