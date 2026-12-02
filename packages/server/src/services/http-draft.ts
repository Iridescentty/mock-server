import { detectEnvelope, parseEnvelope } from "@mock-server/shared";
import type { Json } from "@mock-server/shared";
export function httpDraft(path: string, method: string, value: Json) {
  const envelope = detectEnvelope(value),
    { data, schema, page } = parseEnvelope(envelope, value);
  return {
    name: method + " " + path.split("?")[0],
    path: path.split("?")[0],
    method,
    envelopeId: envelope.id,
    schema,
    scenes: [
      {
        id: "normal",
        name: "默认正常回包",
        isDefault: true,
        type: "CUSTOM_DATA",
        data,
        page,
      },
    ],
    activeSceneId: "normal",
  };
}
