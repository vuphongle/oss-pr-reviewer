import { categorySchema, riskLevelSchema, severitySchema } from '../review/schema.js';

// Use the supported JSON Schema subset on the wire. Local Zod validation still
// enforces positive line numbers and nonempty strings after trimming.
function objectSchema(properties: Record<string, unknown>) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}
const text = { type: 'string' };
export const format = {
  type: 'json_schema',
  schema: objectSchema({
    summary: text,
    riskLevel: { type: 'string', enum: riskLevelSchema.options },
    findings: {
      type: 'array',
      items: objectSchema({
        severity: { type: 'string', enum: severitySchema.options },
        category: { type: 'string', enum: categorySchema.options },
        title: text,
        file: text,
        line: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
        explanation: text,
        recommendation: text,
      }),
    },
  }),
};

export const gatewayFormat = {
  type: 'json_schema',
  json_schema: { name: 'pr_review', strict: true, schema: format.schema },
};
