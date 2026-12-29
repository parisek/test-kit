/**
 * portadesign/no-deprecated-dependency
 *
 * Disallow imports of packages the project has retired by doctrine. Each
 * entry carries a migration message pointing at the replacement.
 *
 * Tippy.js was retired in favor of native `<dialog>` / `popover` /
 * `@alpinejs/ui` / `@floating-ui/dom`.
 * jQuery is retired in favor of vanilla DOM + Alpine.
 *
 * The deprecation list is configurable per project:
 *   "portadesign/no-deprecated-dependency": ["error", {
 *     deprecated: { "tippy.js": "use @floating-ui/dom" }
 *   }]
 *
 * Severity: error. A disable comment is reserved for a single line during
 * migration, with the reason referencing the migration ticket.
 *
 * Cross-tool note: this catches the IMPORT only. Removing the import but
 * leaving the package in `dependencies` still ships the bundle (tree-shaking
 * is opportunistic). A complementary `package.json` check
 * verifies the dependency entry is also gone.
 */

const DEFAULT_DEPRECATED = {
	"tippy.js":
		"Tippy.js is archived. Use @floating-ui/dom + an x-tooltip directive.",
	jquery:
		"jQuery is retired. Use vanilla DOM + Alpine directives.",
};

export default {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow imports of dependencies the project has retired by doctrine.",
		},
		schema: [
			{
				type: "object",
				properties: {
					deprecated: {
						type: "object",
						additionalProperties: { type: "string" },
					},
				},
				additionalProperties: false,
			},
		],
		messages: {
			deprecated: "Dependency '{{source}}' is retired. {{reason}}",
		},
	},

	create(context) {
		const options = context.options[0] || {};
		const deprecated = options.deprecated || DEFAULT_DEPRECATED;

		// The longest entry wins, so the order of the entries does not matter.
		const names = Object.keys(deprecated).sort((a, b) => b.length - a.length);

		function check(node) {
			// A template literal without a variable is a plain string: import(`jquery`).
			const source = node.source?.type === "TemplateLiteral" && node.source.expressions.length === 0
				? node.source.quasis[0].value.cooked
				: node.source?.value;
			if (typeof source !== "string") {
				return; // `export { x }`, or `import(variable)`.
			}
			// A file inside the package counts too: `tippy.js/dist/tippy.css`.
			const name = names.find((key) => source === key || source.startsWith(`${key}/`));
			if (name) {
				context.report({
					node,
					messageId: "deprecated",
					data: { source, reason: deprecated[name] },
				});
			}
		}

		return {
			ImportDeclaration: check,
			ImportExpression: check,
			ExportNamedDeclaration: check,
			ExportAllDeclaration: check,
		};
	},
};
