import type { Catalog, DatabaseState } from "@mock-server/shared";
import { businessKey, collections, id, requireValue } from "../db/state.js";
export function exportCatalog(s: DatabaseState, groupIds?: string[]): Catalog {
  const groups = s.groups.filter((x) => !groupIds || groupIds.includes(x.id));
  const httpEndpoints = s.httpEndpoints.filter((e) =>
      groups.some((g) => g.id === e.groupId),
    ),
    ndbEndpoints = s.ndbEndpoints.filter((e) =>
      groups.some((g) => g.id === e.groupId),
    );
  const refs = [...httpEndpoints, ...ndbEndpoints].flatMap((e) =>
    e.scenes.map((s) => s.errorTemplateId),
  );
  return {
    groups,
    httpEndpoints,
    ndbEndpoints,
    envelopes: s.envelopes.filter(
      (e) => !groupIds || httpEndpoints.some((h) => h.envelopeId === e.id),
    ),
    errorTemplates: s.errorTemplates.filter(
      (t) => !groupIds || refs.includes(t.id),
    ),
  };
}
export function mergeCatalog(
  s: DatabaseState,
  catalog: Catalog,
  strategy = "incremental",
) {
  requireValue(["incremental", "overwrite"].includes(strategy), "导入策略无效");
  const report: { kind: string; name: string; action: string }[] = [],
    maps = new Map<string, string>();
  const ref = (k: string, v: string) => {
    const key = maps.get(k + ":" + v);
    requireValue(key, "缺少关联项 " + v);
    return key;
  };
  for (const k of collections) {
    requireValue(Array.isArray(catalog[k]), "配置文件结构不完整");
    const list = s[k] as any[];
    for (const raw of catalog[k]) {
      const item: any = structuredClone(raw),
        existing = list.find((x) => businessKey(k, x) === businessKey(k, item));
      const action = existing
        ? existing.builtin || strategy === "incremental"
          ? "skip"
          : "update"
        : "create";
      report.push({ kind: k, name: item.name, action });
      maps.set(k + ":" + item.id, existing?.id ?? id());
      item.id = ref(k, item.id);
      if (action === "skip") continue;
      if (k === "httpEndpoints" || k === "ndbEndpoints") {
        item.groupId = ref("groups", item.groupId);
        if (k === "httpEndpoints")
          item.envelopeId = ref("envelopes", item.envelopeId);
        for (const scene of item.scenes)
          if (scene.type === "ERROR_REF")
            scene.errorTemplateId = ref(
              "errorTemplates",
              scene.errorTemplateId,
            );
        const normal = item.scenes.find((x: any) => x.isDefault);
        if (existing && normal) {
          const oldId = normal.id;
          normal.id = existing.scenes.find((x: any) => x.isDefault).id;
          if (item.activeSceneId === oldId) item.activeSceneId = normal.id;
          for (const rule of item.conditionRules)
            if (rule.sceneId === oldId) rule.sceneId = normal.id;
        }
      } else item.builtin = false;
      if (existing) list[list.indexOf(existing)] = item;
      else list.push(item);
    }
  }
  return report;
}
