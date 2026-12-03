import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorplanDocument } from "../src/domain/floorplan/types";
import {
  ANALYZE_CONFIG_STORAGE_KEY,
  FloorplanAnalyzeInvalidError,
  FloorplanAnalyzeUnavailableError,
  analyzeFloorplanImage,
  analyzeViaAiTask,
  analyzeViaAnthropic,
  analyzeViaOpenAi,
  analyzeViaQueryImage,
  buildFloorplanPrompt,
  extractJsonPayload,
  loadAnalyzeConfig,
  migrateLegacyAnalyze,
  missingAnalyzeFields,
  saveAnalyzeConfig,
  uploadFloorplanMedia,
  type AiTaskConfig,
  type AnalyzeConfig,
  type HaQueryImageConfig
} from "../src/features/floorplan/editor/analyze";

const DATA_URL = "data:image/png;base64,AAAA";

const FLOOR_JSON = JSON.stringify({
  version: 1,
  unit: "m",
  floors: [{ id: "f1", rooms: [{ id: "r1", name: "客厅", points: [[0, 0], [4, 0], [4, 3]] }] }]
}) as string;

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

function fetchCapture(respond?: (url: string) => unknown): { url: string; init: RequestInit }[] {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = respond ? respond(url) : {};
      return jsonResponse(body);
    })
  );
  return calls;
}

function hassWithAiTask(text: string | null) {
  return {
    callWS: vi.fn(async (_msg: Record<string, unknown>): Promise<unknown> => ({ response: { text } }))
  };
}

/** 最小 fake：真 Blob（FileReader/FormData 才认）+ name。 */
function fakeFile(name = "户型图.jpg"): File {
  const blob = new Blob(["abCD"], { type: "image/jpeg" });
  return Object.assign(blob, { name }) as unknown as File;
}

function hassForUpload() {
  return {
    auth: { accessToken: "token" },
    callWS: vi.fn(async (msg: { type: string; service?: string }) =>
      msg.service === "query_image"
        ? { response: { choices: [{ message: { content: FLOOR_JSON } }] } }
        : { response: { text: FLOOR_JSON } }
    ),
    callService: vi.fn(async () => ({ text: FLOOR_JSON }))
  };
}

/** 上传走原生 fetch + Bearer accessToken；stub 全局 fetch 捕获 init。 */
function stubUploadFetch(payload: unknown): { url: string; init: RequestInit }[] {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(payload);
    })
  );
  return calls;
}

describe("buildFloorplanPrompt", () => {
  it("states the v1 contract and demands plain JSON", () => {
    const prompt = buildFloorplanPrompt();
    expect(prompt).toContain('"version": 1');
    expect(prompt).toContain('"unit": "m"');
    expect(prompt).toContain("points");
    expect(prompt).toContain("不要");
  });
});

describe("extractJsonPayload", () => {
  it("parses plain json", () => {
    expect(extractJsonPayload(FLOOR_JSON)).toEqual(JSON.parse(FLOOR_JSON));
  });

  it("strips markdown fences", () => {
    expect(extractJsonPayload("```json\n" + FLOOR_JSON + "\n```")).toEqual(JSON.parse(FLOOR_JSON));
  });

  it("extracts the first balanced object from prose", () => {
    expect(extractJsonPayload("好的，以下是结果：\n" + FLOOR_JSON + "\n希望有帮助")).toEqual(
      JSON.parse(FLOOR_JSON)
    );
  });

  it("returns null for garbage", () => {
    expect(extractJsonPayload("完全不是 JSON")).toBeNull();
  });
});

describe("analyze config persistence", () => {
  // happy-dom 环境不带 localStorage（Node 22 的实验实现需要 --localstorage-file），
  // 用最小 stub 模拟；实现代码跑在真实浏览器里，无需防御。
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips an openai config", () => {
    const cfg: AnalyzeConfig = { mode: "openai", baseUrl: "https://api.example.com", model: "gpt-x", apiKey: "sk-1" };
    saveAnalyzeConfig(cfg);
    expect(loadAnalyzeConfig()).toEqual(cfg);
  });

  it("returns null for corrupt data and clears on null", () => {
    store.set(ANALYZE_CONFIG_STORAGE_KEY, "{bad");
    expect(loadAnalyzeConfig()).toBeNull();
    saveAnalyzeConfig({ mode: "openai", baseUrl: "u", model: "m", apiKey: "k" });
    saveAnalyzeConfig(null);
    expect(loadAnalyzeConfig()).toBeNull();
  });
});

describe("missingAnalyzeFields", () => {
  it("reports missing fields per mode", () => {
    expect(missingAnalyzeFields({ mode: "openai", baseUrl: "u", model: "", apiKey: "k" })).toContain("API 地址");
    expect(missingAnalyzeFields({ mode: "anthropic", baseUrl: "", model: "m", apiKey: "k" })).toContain("API 地址");
    // ai_task：task_name 只是标签、实体留空走 HA 首选，两者都不卡用户。
    expect(missingAnalyzeFields({ mode: "ai_task", taskName: "" })).toBeNull();
    expect(missingAnalyzeFields({ mode: "ha_query_image", entryId: "e", model: "m" })).toBeNull();
  });

  it("returns null when complete", () => {
    expect(missingAnalyzeFields({ mode: "openai", baseUrl: "u", model: "m", apiKey: "k" })).toBeNull();
    expect(missingAnalyzeFields({ mode: "ai_task", taskName: "t", mediaContentId: "x" })).toBeNull();
  });
});

describe("analyzeViaOpenAi", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts chat completions with the image and returns the text", async () => {
    const calls = fetchCapture(() => ({ choices: [{ message: { content: FLOOR_JSON } }] }));
    const text = await analyzeViaOpenAi(
      { mode: "openai", baseUrl: "https://api.example.com/", model: "gpt-x", apiKey: "sk-1" },
      DATA_URL
    );
    expect(text).toBe(FLOOR_JSON);
    expect(calls[0].url).toBe("https://api.example.com/chat/completions");
  });

  it("sends bearer auth and image_url data url", async () => {
    const calls = fetchCapture(() => ({ choices: [{ message: { content: FLOOR_JSON } }] }));
    await analyzeViaOpenAi(
      { mode: "openai", baseUrl: "https://api.example.com", model: "gpt-x", apiKey: "sk-1" },
      DATA_URL
    );
    const { url, init } = calls[0];
    expect(url).toBe("https://api.example.com/chat/completions");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer sk-1");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("gpt-x");
    expect(body.messages[0].content).toEqual([
      { type: "text", text: expect.stringContaining("version") },
      { type: "image_url", image_url: { url: DATA_URL } }
    ]);
  });
});

describe("analyzeViaAnthropic", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts messages api with base64 image and browser access header", async () => {
    const calls = fetchCapture(() => ({ content: [{ type: "text", text: FLOOR_JSON }] }));
    const text = await analyzeViaAnthropic(
      { mode: "anthropic", baseUrl: "https://api.example.com", model: "claude-x", apiKey: "ak-1" },
      DATA_URL
    );
    expect(text).toBe(FLOOR_JSON);
    const { url, init } = calls[0];
    expect(url).toBe("https://api.example.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("ak-1");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("claude-x");
    expect(body.messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "AAAA" }
    });
  });
});

describe("analyzeViaAiTask", () => {
  it("calls generate_data with attachments, a text structure and returns text", async () => {
    const hass = hassWithAiTask(FLOOR_JSON);
    const cfg: AiTaskConfig = { mode: "ai_task", taskName: "户型识别" };
    const text = await analyzeViaAiTask(hass as never, cfg, "media-source://local-media/a.png");
    expect(text).toBe(FLOOR_JSON);
    const call = hass.callWS.mock.calls[0][0] as { type: string; domain: string; service: string; return_response: boolean; service_data: Record<string, unknown> };
    expect(call).toMatchObject({
      type: "call_service",
      domain: "ai_task",
      service: "generate_data",
      return_response: true
    });
    expect(call.service_data).toMatchObject({
      task_name: "户型识别",
      instructions: expect.stringContaining("version"),
      attachments: [{ media_content_id: "media-source://local-media/a.png" }],
      // structure 不是 JSON Schema：顶层每个键就是输出字段，值是 selector
      structure: { text: { selector: { text: { multiline: true } } } }
    });
    // 实体留空不带 entity_id：走 HA 的首选实体
    expect(call.service_data.entity_id).toBeUndefined();
  });

  it("passes the chosen task entity as entity_id", async () => {
    const hass = hassWithAiTask(FLOOR_JSON);
    await analyzeViaAiTask(
      hass as never,
      { mode: "ai_task", taskName: "户型识别", entityId: "task.openai" },
      "media-source://local-media/a.png"
    );
    const call = hass.callWS.mock.calls[0][0] as { service_data: Record<string, unknown> };
    expect(call.service_data.entity_id).toBe("task.openai");
  });

  it("reads the text nested in data when the provider returns a structured result", async () => {
    const hass = hassWithAiTask(null);
    // haCallWithResponse 解包 response 后剩 {data:{text}}
    hass.callWS.mockResolvedValue({ response: { data: { text: FLOOR_JSON } } });
    const text = await analyzeViaAiTask(hass as never, { mode: "ai_task", taskName: "" }, "media-source://local-media/a.png");
    expect(text).toBe(FLOOR_JSON);
    const call = hass.callWS.mock.calls[0][0] as { service_data: Record<string, unknown> };
    expect(call.service_data.task_name).toBe("户型图识别");
  });
});

describe("analyzeFloorplanImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("routes to openai and parses a fenced draft", async () => {
    fetchCapture(() => ({ choices: [{ message: { content: "```json\n" + FLOOR_JSON + "\n```" } }] }));
    const doc = await analyzeFloorplanImage(
      { callService: vi.fn() } as never,
      fakeFile(),
      { mode: "openai", baseUrl: "https://api.example.com", model: "gpt-x", apiKey: "sk-1" }
    );
    const parsed = doc as FloorplanDocument;
    expect(parsed.version).toBe(1);
    expect(parsed.floors[0].rooms[0].name).toBe("客厅");
  });

  it("uploads to ha media then routes to ai_task", async () => {
    stubUploadFetch({ media_content_id: "media-source://media_source/local/户型图.jpg" });
    const hass = hassForUpload();
    const doc = await analyzeFloorplanImage(hass as never, fakeFile(), {
      mode: "ai_task",
      taskName: "t",
      mediaContentId: ""
    });
    expect((doc as FloorplanDocument).version).toBe(1);
    expect(hass.callWS).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "call_service",
        domain: "ai_task",
        service: "generate_data",
        return_response: true,
        service_data: expect.objectContaining({ attachments: [{ media_content_id: "media-source://media_source/local/户型图.jpg" }] })
      })
    );
  });

  it("throws FloorplanAnalyzeInvalidError when the model output is not a floorplan", async () => {
    fetchCapture(() => ({ choices: [{ message: { content: "{\"hello\":\"world\"}" } }] }));
    await expect(
      analyzeFloorplanImage(
        { callService: vi.fn() } as never,
        fakeFile(),
        { mode: "openai", baseUrl: "https://api.example.com", model: "gpt-x", apiKey: "sk-1" }
      )
    ).rejects.toBeInstanceOf(FloorplanAnalyzeInvalidError);
  });
});


describe("uploadFloorplanMedia", () => {
  it("posts multipart with Bearer accessToken via native fetch", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ media_content_id: "media-source://media_source/local/户型图.jpg" }) })));
    const hass = hassForUpload();
    const { mediaContentId, localPaths } = await uploadFloorplanMedia(hass as never, fakeFile(), "户型图.jpg");
    expect(mediaContentId).toBe("media-source://media_source/local/户型图.jpg");
    expect(localPaths[0]).toBe("/media/户型图.jpg");
    expect(localPaths[1]).toBe("/config/media/户型图.jpg");
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0][0]).toBe("/api/media_source/local_source/upload");
    expect(calls[0][1].method).toBe("POST");
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer token");
    const form = calls[0][1].body as FormData;
    expect(form.get("media_content_id")).toBe("media-source://media_source/local");
    vi.unstubAllGlobals();
  });

  it("reports a friendly error when the upload endpoint fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => null })));
    const hass = { auth: { accessToken: "t" } };
    await expect(uploadFloorplanMedia(hass as never, fakeFile(), "a.jpg")).rejects.toBeInstanceOf(
      FloorplanAnalyzeUnavailableError
    );
    vi.unstubAllGlobals();
  });
});

describe("analyzeViaQueryImage", () => {
  const cfg: HaQueryImageConfig = { mode: "ha_query_image", entryId: "entry-1", model: "gpt-5.4-mini" };

  it("calls query_image through callWS with return_response and extracts the text", async () => {
    const hass = {
      callWS: vi.fn(async () => ({ response: { choices: [{ message: { content: FLOOR_JSON } }] } }))
    };
    const text = await analyzeViaQueryImage(hass as never, cfg, ["/media/户型图.jpg"]);
    expect(text).toBe(FLOOR_JSON);
    expect(hass.callWS).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "call_service",
        domain: "extended_openai_conversation",
        service: "query_image",
        return_response: true,
        service_data: {
          config_entry: "entry-1",
          model: "gpt-5.4-mini",
          prompt: expect.stringContaining("version"),
          images: [{ url: "/media/户型图.jpg" }],
          max_tokens: expect.any(Number)
        }
      })
    );
  });

  it("retries the next candidate path when the first does not exist", async () => {
    const hass = {
      callWS: vi
        .fn()
        .mockRejectedValueOnce(new Error("extended_openai_conversation.query_image 调用失败：`/media/a.jpg` does not exist"))
        .mockResolvedValueOnce({ response: { choices: [{ message: { content: FLOOR_JSON } }] } })
    };
    expect(await analyzeViaQueryImage(hass as never, cfg, ["/media/a.jpg", "/config/media/a.jpg"])).toBe(FLOOR_JSON);
    expect(hass.callWS).toHaveBeenCalledTimes(2);
  });

  it("wraps service errors as availability errors", async () => {
    const hass = { callWS: vi.fn(async () => { throw new Error("Cannot read `x`"); }) };
    await expect(analyzeViaQueryImage(hass as never, cfg, ["/media/a.jpg"])).rejects.toThrow(
      /query_image 调用失败/
    );
  });

  it("accepts split content arrays from gateways", async () => {
    const hass = {
      callWS: vi.fn(async () => ({
        response: { choices: [{ message: { content: [{ type: "text", text: FLOOR_JSON }] } }] }
      }))
    };
    expect(await analyzeViaQueryImage(hass as never, cfg, ["/media/a.jpg"])).toBe(FLOOR_JSON);
  });
});

describe("ha_query_image config", () => {
  it("round-trips and validates like the other modes", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      }
    });
    const cfg: AnalyzeConfig = { mode: "ha_query_image", entryId: "e1", model: "gpt-5.4-mini" };
    saveAnalyzeConfig(cfg);
    expect(loadAnalyzeConfig()).toEqual(cfg);
    expect(missingAnalyzeFields({ mode: "ha_query_image", entryId: "", model: "m" })).toMatch(/集成条目/);
    expect(missingAnalyzeFields({ mode: "ha_query_image", entryId: "e1", model: "" })).toMatch(/模型名/);
    expect(missingAnalyzeFields(cfg)).toBeNull();
    saveAnalyzeConfig(null);
    vi.unstubAllGlobals();
  });

  it("routes to query_image through the upload flow", async () => {
    stubUploadFetch({ media_content_id: "media-source://media_source/local/户型图.jpg" });
    const hass = hassForUpload();
    const doc = await analyzeFloorplanImage(hass as never, fakeFile(), {
      mode: "ha_query_image",
      entryId: "entry-1",
      model: "gpt-5.4-mini"
    });
    expect((doc as FloorplanDocument).version).toBe(1);
    expect(hass.callWS).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "call_service",
        domain: "extended_openai_conversation",
        service: "query_image",
        return_response: true,
        service_data: expect.objectContaining({ images: [{ url: "/media/户型图.jpg" }] })
      })
    );
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "media_source/local_source/remove",
      media_content_id: "media-source://media_source/local/户型图.jpg"
    });
  });

  it("explains CORS instead of a bare Failed to fetch for direct channels", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    await expect(
      analyzeFloorplanImage(
        { callService: vi.fn() } as never,
        fakeFile(),
        { mode: "openai", baseUrl: "https://api.example.com", model: "gpt-x", apiKey: "sk-1" }
      )
    ).rejects.toThrow(/CORS/);
  });

  it("migrates legacy direct-call configs to ha_query_image when the service exists", () => {
    expect(migrateLegacyAnalyze({ mode: "openai", baseUrl: "u", model: "m", apiKey: "k" }, true, "entry-9")).toEqual({
      mode: "ha_query_image",
      entryId: "entry-9",
      model: "gpt-5.6-luna"
    });
    expect(migrateLegacyAnalyze({ mode: "anthropic", baseUrl: "u", model: "m", apiKey: "k" }, true, null)).toMatchObject({
      entryId: ""
    });
    // 没有 query_image 服务时保留旧配置：直调是唯一通路，不能替用户清掉。
    expect(migrateLegacyAnalyze({ mode: "openai", baseUrl: "u", model: "m", apiKey: "k" }, false, "entry-9")).toBeNull();
    expect(migrateLegacyAnalyze({ mode: "ha_query_image", entryId: "e1", model: "m" }, true, "entry-9")).toBeNull();
    expect(migrateLegacyAnalyze({ mode: "ai_task", taskName: "t" }, true, "entry-9")).toBeNull();
  });
});
