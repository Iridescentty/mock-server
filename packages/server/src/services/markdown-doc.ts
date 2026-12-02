import { wrap } from "@mock-server/shared";
import type { DatabaseState, Field, ShareData } from "@mock-server/shared";
export function documentation(
  s: DatabaseState,
  q: URLSearchParams,
  addresses: { http: string; ndb: string },
): ShareData {
  const match = (e: { id: string; groupId: string }) =>
    (!q.get("groupId") || e.groupId === q.get("groupId")) &&
    (!q.get("endpointId") || e.id === q.get("endpointId"));
  const sections: string[] = [];
  const table = (headers: string[], rows: unknown[][]) =>
    [headers, headers.map(() => "---"), ...rows]
      .map(
        (r) =>
          "| " +
          r
            .map((v) =>
              String(v ?? "")
                .replaceAll("|", "\\|")
                .replaceAll("\n", " "),
            )
            .join(" | ") +
          " |",
      )
      .join("\n");
  const sample = (data: unknown) =>
    "\n```json\n" + JSON.stringify(data, null, 2) + "\n```";
  const fields = (f: Field, path = ""): string[][] => [
    [path + f.key, f.type, f.description ?? ""],
    ...(f.children ?? []).flatMap((child) =>
      fields(child, path + (f.key ? f.key + "." : "")),
    ),
  ];
  for (const e of [...s.httpEndpoints, ...s.ndbEndpoints].filter(match)) {
    const scene = e.scenes.find((s) => s.isDefault)!;
    const lines = ["## " + e.name, e.description ?? ""];
    if ("method" in e) {
      lines.push(
        e.method + " " + addresses.http + e.path,
        "### 请求参数",
        table(
          ["名称", "位置", "类型", "必填", "说明"],
          e.params.map((p) => [
            p.name,
            p.source,
            p.type,
            p.required ? "是" : "否",
            p.description,
          ]),
        ),
        "### 返回字段",
        table(["字段", "类型", "说明"], fields(e.schema)),
        "### 正常响应",
        sample(
          wrap(
            s.envelopes.find((x) => x.id === e.envelopeId)!,
            scene.data,
            scene.page,
            e.schema,
          ),
        ),
      );
    } else {
      const data = scene.data as any,
        tables = e.tableMode === "MULTI" ? data.tables : { [e.target]: data };
      lines.push(
        addresses.ndb,
        e.mode,
        "\n```js\ntable.query(" +
          JSON.stringify(
            e.mode === "SQL" ? "select * from " + e.target : e.target + "()",
          ) +
          ")\n```",
        "### 匹配条件",
        sample(e.features),
      );
      for (const [name, t] of Object.entries<any>(tables))
        lines.push(
          "### " + name,
          table(
            ["字段", "类型", "精度", "主键", "说明"],
            t.fields.map((f: any) => [
              f.name,
              f.type,
              /x(\d+)/.exec(f.type)?.[1],
              f.primaryKey ? "是" : "否",
              f.description,
            ]),
          ),
          table(
            t.fields.map((f: any) => f.name),
            t.rows.map((r: any) =>
              t.fields.map((f: any) => JSON.stringify(r[f.name])),
            ),
          ),
        );
    }
    const errors = e.scenes
      .filter((x) => x.type !== "CUSTOM_DATA")
      .map((x) => {
        const f =
          x.inlineError ??
          s.errorTemplates.find((t) => t.id === x.errorTemplateId);
        return [
          x.name,
          f?.status ?? f?.msg_code,
          f?.msg ?? JSON.stringify(f?.body),
          JSON.stringify(e.conditionRules.filter((r) => r.sceneId === x.id)),
        ];
      });
    if (errors.length)
      lines.push(
        "### 异常场景",
        table(["场景", "状态码", "响应", "触发规则"], errors),
      );
    sections.push(lines.join("\n\n"));
  }
  return {
    envelopes: s.envelopes,
    errorTemplates: s.errorTemplates,
    markdown: ["# 接口文档", ...sections].join("\n\n"),
    httpEndpoints: s.httpEndpoints.filter(match),
    ndbEndpoints: s.ndbEndpoints.filter(match),
    addresses,
  };
}
