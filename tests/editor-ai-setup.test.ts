/**
 * 识图通道默认走 HA 集成、在面板里直接配置，以及新用户一打开就有一个楼层。
 *
 * 对应用户提的三件事（2026-12-07）：「AI 识别默认选 HA 集成识别」「依赖的集成默认装进定制 HA」
 * 「没有楼层的时候默认创建一个」。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFloorplanDocumentCache } from "../src/domain/floorplan/loader";
import { LucoreFloorplanEditor } from "../src/features/floorplan/editor/panel";
import {
  ANALYZE_CONFIG_STORAGE_KEY,
  aiProviderPresets,
  configureHaAi,
  defaultHaQueryImageConfig,
  fetchHaAiStatus,
  type HaAiStatus
} from "../src/features/floorplan/editor/analyze";

/** 测试里要直接读写面板的私有状态，统一按宽松句柄用。 */
type Panel = Record<string, any>;
type WsMessage = Record<string, any>;

function status(overrides: Partial<HaAiStatus> = {}): HaAiStatus {
  return { available: true, loaded: false, entries: [], default: null, ...overrides };
}

/** 编辑器启动时会问 HA：注册表（一律空）、lucore_floorplan 的服务（交给 onService）。 */
function fakeHass(onService: (message: WsMessage) => unknown, states: Record<string, unknown> = {}) {
  return {
    states,
    services: {},
    user: { id: "u1", is_admin: true, is_owner: true },
    callWS: vi.fn(async (message: WsMessage): Promise<unknown> => {
      if (message.type === "call_service") {
        return { [`lucore_floorplan.${message.service}`]: await onService(message) };
      }
      return [];
    })
  };
}

async function settle(el: Panel, rounds = 12): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await el.updateComplete;
    await Promise.resolve();
  }
}

/** 没保存过户型（fetch 一律失败）时挂编辑器。 */
async function mount(hass: unknown): Promise<Panel> {
  resetFloorplanDocumentCache();
  const el = new LucoreFloorplanEditor() as unknown as Panel;
  document.body.append(el as unknown as Node);
  el.hass = hass;
  await settle(el);
  return el;
}

function savedConfig(): Record<string, unknown> | null {
  const raw = localStorage.getItem(ANALYZE_CONFIG_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
}

beforeEach(() => {
  // happy-dom 环境不带 localStorage（Node 的实验实现需要 --localstorage-file）：与其它用例一样给一个基于 Map 的替身。
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear()
  });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
});

afterEach(async () => {
  // 用 remove() 而不是清空 body：Lit 排队中的更新还要找到自己的父节点
  for (const el of Array.from(document.body.children)) (el as unknown as { remove?: () => void }).remove?.();
  await Promise.resolve();
  vi.unstubAllGlobals();
});

describe("识图通道默认配置", () => {
  it("优先用 HA 侧记住的条目与模型，其次第一个已加载的条目", () => {
    const entries = [
      { entry_id: "e1", title: "旧", loaded: false },
      { entry_id: "e2", title: "新", loaded: true }
    ];
    expect(defaultHaQueryImageConfig(status({ entries, default: { entry_id: "e1", model: "glm-4.6v" } }))).toEqual({
      mode: "ha_query_image",
      entryId: "e1",
      model: "glm-4.6v"
    });
    expect(defaultHaQueryImageConfig(status({ entries }))).toMatchObject({ entryId: "e2" });
    expect(defaultHaQueryImageConfig(null)).toEqual({ mode: "ha_query_image", entryId: "", model: "gpt-5.6-luna" });
  });

  it("读不到 HA 侧状态时返回 null，读到时拆掉服务名那一层", async () => {
    const ok = { callWS: vi.fn(async () => ({ "lucore_floorplan.ai_status": status({ loaded: true }) })) };
    expect(await fetchHaAiStatus(ok as never)).toMatchObject({ available: true, loaded: true });
    // HA 2026.10 真实的返回形状（验证容器里实测）：{ context, response: {...} }
    const enveloped = { callWS: vi.fn(async () => ({ context: { id: "c1" }, response: status({ loaded: true }) })) };
    expect(await fetchHaAiStatus(enveloped as never)).toMatchObject({ available: true, loaded: true, entries: expect.any(Array) });
    const failing = { callWS: vi.fn(async () => { throw new Error("no service"); }) };
    expect(await fetchHaAiStatus(failing as never)).toBeNull();
    const wrongShape = { callWS: vi.fn(async () => ({ response: { text: "…" } })) };
    expect(await fetchHaAiStatus(wrongShape as never)).toBeNull();
  });

  it("配置时把接口地址、Key、模型原样发给 HA，并把 HA 的状态带回来", async () => {
    const callWS = vi.fn(async () => ({ context: { id: "c2" }, response: { ...status(), configured_entry_id: "e9" } }));
    const result = await configureHaAi({ callWS } as never, { baseUrl: "https://example.test/v1", apiKey: "sk-secret", model: "m1" });
    expect(result.configured_entry_id).toBe("e9");
    expect(callWS).toHaveBeenCalledWith({
      type: "call_service",
      domain: "lucore_floorplan",
      service: "ai_configure",
      service_data: { base_url: "https://example.test/v1", api_key: "sk-secret", model: "m1" },
      return_response: true
    });
  });

  it("常用服务商都带接口地址与示例模型，自定义那一项留空", () => {
    const presets = aiProviderPresets("zh-Hans");
    const ids = presets.map((preset) => preset.id);
    expect(ids).toEqual(["zhipu", "dashscope", "openai", "custom"]);
    for (const preset of presets.slice(0, 3)) {
      expect(preset.baseUrl).toMatch(/^https:\/\//);
      expect(preset.models.length).toBeGreaterThan(0);
    }
    expect(presets[3]).toMatchObject({ baseUrl: "", models: [] });
    // 服务商预设的名称与提示都已接入双语词条（D-P1-3）
    expect(presets[0].label).toBe("智谱 GLM（open.bigmodel.cn）");
    expect(aiProviderPresets("en")[0].label).toBe("Zhipu GLM (open.bigmodel.cn)");
  });
});

describe("编辑器面板里的识图通道", () => {
  it("定制版带识图集成：没保存过配置时默认就是「HA 集成识图」", async () => {
    const hass = fakeHass(() => status());
    const el = await mount(hass);
    expect(el.aiStatus).toMatchObject({ available: true, loaded: false });
    expect(el.analyzeCfg).toEqual({ mode: "ha_query_image", entryId: "", model: "gpt-5.6-luna" });
    expect(savedConfig()).toMatchObject({ mode: "ha_query_image" });
  });

  it("HA 侧记住过条目与模型：直接用那两个值", async () => {
    const remembered = status({
      loaded: true,
      entries: [{ entry_id: "e2", title: "户型图识别", loaded: true }],
      default: { entry_id: "e2", model: "glm-4.6v" }
    });
    const el = await mount(fakeHass(() => remembered));
    expect(el.analyzeCfg).toEqual({ mode: "ha_query_image", entryId: "e2", model: "glm-4.6v" });
    expect(el.haAiEntries).toEqual([{ entry_id: "e2", title: "户型图识别", loaded: true }]);
  });

  it("存过的识图条目已被删掉：换成还在的那个", async () => {
    localStorage.setItem(
      ANALYZE_CONFIG_STORAGE_KEY,
      JSON.stringify({ mode: "ha_query_image", entryId: "gone", model: "glm-4.6v" })
    );
    const el = await mount(fakeHass(() => status({ entries: [{ entry_id: "e1", title: "在", loaded: true }] })));
    expect(el.analyzeCfg).toEqual({ mode: "ha_query_image", entryId: "e1", model: "glm-4.6v" });
  });

  it("集成不在时才退到 HA AI 任务通道", async () => {
    const el = await mount(fakeHass(() => status({ available: false }), { "task.chat": { state: "idle" } }));
    expect(el.analyzeCfg).toEqual({ mode: "ai_task", taskName: "户型图识别" });
  });

  it("还没配识图服务时在「底图」里直接给配置表单；保存只经 HA，浏览器不存 Key", async () => {
    const configured = status({
      loaded: true,
      entries: [{ entry_id: "e1", title: "户型图识别", loaded: true }],
      default: { entry_id: "e1", model: "glm-4.6v" }
    });
    const hass = fakeHass((message) => (message.service === "ai_configure" ? { ...configured, configured_entry_id: "e1" } : status()));
    const el = await mount(hass);
    el.sheet = "base";
    await settle(el, 2);

    const form = el.renderRoot.querySelector(".ai-setup") as HTMLElement | null;
    expect(form).not.toBeNull();
    const provider = form!.querySelector("[data-ai-provider]") as HTMLSelectElement;
    expect(Array.from(provider.options).map((option) => option.value)).toEqual(["zhipu", "dashscope", "openai", "custom"]);
    expect((form!.querySelector("[data-ai-base-url]") as HTMLInputElement).value).toBe(aiProviderPresets()[0].baseUrl);
    provider.value = "openai";
    provider.dispatchEvent(new Event("change"));
    expect((form!.querySelector("[data-ai-base-url]") as HTMLInputElement).value).toBe("https://api.openai.com/v1");
    expect((form!.querySelector("[data-ai-model]") as HTMLInputElement).value).toBe("gpt-4.1-mini");

    (form!.querySelector("[data-ai-api-key]") as HTMLInputElement).value = "  sk-secret  ";
    (form!.querySelector("button") as HTMLButtonElement).click();
    await settle(el);

    const sent = hass.callWS.mock.calls.map(([message]) => message as WsMessage).find((message) => message.service === "ai_configure");
    expect(sent).toMatchObject({
      domain: "lucore_floorplan",
      service_data: { base_url: "https://api.openai.com/v1", api_key: "sk-secret", model: "gpt-4.1-mini" },
      return_response: true
    });
    expect(el.analyzeCfg).toEqual({ mode: "ha_query_image", entryId: "e1", model: "glm-4.6v" });
    expect(JSON.stringify(savedConfig())).not.toContain("sk-secret");
    expect(JSON.stringify(localStorage)).not.toContain("sk-secret");
    // 保存后不再显示配置表单，改成选条目
    await settle(el, 2);
    expect(el.renderRoot.querySelector(".ai-setup")).toBeNull();
    // 「底图」里有好几个下拉（通道、识图条目）：按选项认出识图条目那一个
    const selects = Array.from(el.renderRoot.querySelectorAll(".ai-settings select")) as HTMLSelectElement[];
    expect(selects.map((select) => Array.from(select.options).map((option) => option.textContent))).toContainEqual([
      "户型图识别"
    ]);
  });

  it("HA 拒绝时把原因显示出来，表单留着", async () => {
    const hass = fakeHass((message) => {
      if (message.service === "ai_configure") throw new Error("接口地址能连上，但拒绝了这把 API Key");
      return status();
    });
    const el = await mount(hass);
    el.sheet = "base";
    await settle(el, 2);
    const form = el.renderRoot.querySelector(".ai-setup") as HTMLElement;
    (form.querySelector("[data-ai-api-key]") as HTMLInputElement).value = "sk-bad";
    (form.querySelector("button") as HTMLButtonElement).click();
    await settle(el);
    expect(el.aiSetupError).toBe("接口地址能连上，但拒绝了这把 API Key");
    expect(el.aiSetupBusy).toBe(false);
    const shown = el.renderRoot.querySelector(".ai-setup .hint.error") as HTMLElement | null;
    expect(shown?.textContent).toBe("接口地址能连上，但拒绝了这把 API Key");
  });

  it("集成不在：保持原来的「先安装」提示，不给配置表单", async () => {
    const el = await mount(fakeHass(() => status({ available: false })));
    el.sheet = "base";
    el.analyzeCfg = { mode: "ha_query_image", entryId: "", model: "m" };
    await settle(el, 2);
    expect(el.renderRoot.querySelector(".ai-setup")).toBeNull();
    const warn = el.renderRoot.querySelector(".ai-settings .hint.warn") as HTMLElement | null;
    expect(warn?.textContent).toContain("请先安装并配置 Extended OpenAI Conversation");
  });
});

describe("新用户默认得到一个楼层", () => {

  it("没保存过户型、HA 里也没有楼层时自动建第一层，且不算改动", async () => {
    const el = await mount(fakeHass(() => status()));
    expect(el.doc.floors).toHaveLength(1);
    expect(el.doc.floors[0]).toMatchObject({ id: "f1", rooms: [], doors: [], windows: [], furniture: [] });
    expect(el.activeFloorId).toBe("f1");
    expect(el.dirty).toBe(false);
    expect(el.undoStack).toHaveLength(0);
    // 空画布上的三选一照常显示
    expect(el.renderRoot.querySelector(".canvas-empty")).not.toBeNull();
  });

  it("HA 里已经配好楼层时按 HA 的来，不额外造", async () => {
    const hass = fakeHass(() => status());
    hass.callWS = vi.fn(async (message: WsMessage): Promise<unknown> => {
      if (message.type === "call_service") return { [`lucore_floorplan.${message.service}`]: status() };
      if (message.type === "config/floor_registry/list") return [{ floor_id: "ha-2", name: "二楼", level: 2 }];
      return [];
    });
    const el = await mount(hass);
    expect(el.doc.floors.map((floor: { id: string; name?: string }) => [floor.id, floor.name])).toEqual([["ha-2", "二楼"]]);
  });
});
