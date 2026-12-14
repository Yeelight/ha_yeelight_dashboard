import { describe, expect, it } from "vitest";

import {
  cameraSnapshotUrl,
  cameraTokenOf,
  fetchEnergyToday,
  fetchRecentEvents,
  fetchWeatherForecast,
  listCameras,
  listEnergySensors,
  listPlayingMedia,
  normalizeForecast,
  pickWeatherEntity,
  readWeatherNow,
  temperatureSymbol
} from "../src/domain/floorplan/widgets";

type State = { entity_id?: string; state?: string; attributes?: Record<string, unknown> };

function hassWith(states: Record<string, State>, callWS?: (message: Record<string, unknown>) => Promise<unknown>) {
  return { states, callWS: callWS as never, auth: { accessToken: "tok" } };
}

/** 带订阅式通道的 hass：subscribeMessage / callWS 都用 as never 收口，与 hassWith 同一套路。 */
function hassWithSubscription(
  states: Record<string, State>,
  subscribeMessage: (callback: (message: unknown) => void, subscription: Record<string, unknown>) => Promise<unknown>,
  callWS: (message: Record<string, unknown>) => Promise<unknown>
) {
  const connection = { marker: "connection", subscribeMessage: subscribeMessage as never };
  return { states, connection, callWS: callWS as never };
}

describe("天气实体挑选", () => {
  it("没有天气实体时返回 null", () => {
    expect(pickWeatherEntity(hassWith({}))).toBeNull();
    expect(pickWeatherEntity(undefined)).toBeNull();
  });

  it("优先 weather.home", () => {
    const hass = hassWith({
      "weather.zzz": { state: "sunny" },
      "weather.home": { state: "sunny" },
      "weather.aaa": { state: "sunny" }
    });
    expect(pickWeatherEntity(hass)).toBe("weather.home");
  });

  it("没有 home 时取 id 最短的，id 同长按字母序", () => {
    const hass = hassWith({
      "weather.forecast_office_long_name": { state: "sunny" },
      "weather.b": { state: "sunny" },
      "weather.a": { state: "sunny" }
    });
    expect(pickWeatherEntity(hass)).toBe("weather.a");
  });

  it("有真实天气服务时不选演示天气；只有演示天气才用它", () => {
    const mixed = hassWith({
      "weather.aaa_real": { state: "sunny" },
      "weather.demo_home": { state: "snowy" },
      "weather.bbb_real": { state: "sunny" }
    });
    expect(pickWeatherEntity(mixed)).toBe("weather.aaa_real");
    const onlyDemo = hassWith({ "weather.demo_home": { state: "snowy" } });
    expect(pickWeatherEntity(onlyDemo)).toBe("weather.demo_home");
    expect(readWeatherNow(onlyDemo, "weather.demo_home")).toMatchObject({ demo: true });
  });
});

describe("天气实况读取", () => {
  it("读出温度、湿度、风速与单位", () => {
    const hass = hassWith({
      "weather.home": {
        state: "partlycloudy",
        attributes: { friendly_name: "家", temperature: 21.6, humidity: 92, wind_speed: 3.4, temperature_unit: "°C" }
      }
    });
    expect(readWeatherNow(hass, "weather.home")).toEqual({
      entityId: "weather.home",
      name: "家",
      condition: "partlycloudy",
      temperature: 21.6,
      humidity: 92,
      windSpeed: 3.4,
      windSpeedUnit: "km/h",
      feelsLike: null,
      pressure: null,
      pressureUnit: "hPa",
      unit: "°C",
      demo: false
    });
  });

  it("读出体感温度与气压（含单位），脏值不当数字", () => {
    const hass = hassWith({
      "weather.home": {
        state: "sunny",
        attributes: { apparent_temperature: 19.8, pressure: 1013.2, pressure_unit: "hPa" }
      }
    });
    expect(readWeatherNow(hass, "weather.home")).toMatchObject({ feelsLike: 19.8, pressure: 1013.2, pressureUnit: "hPa" });
    const dirty = hassWith({ "weather.home": { state: "sunny", attributes: { apparent_temperature: "20", pressure: "x" } } });
    expect(readWeatherNow(dirty, "weather.home")).toMatchObject({ feelsLike: null, pressure: null, pressureUnit: "hPa" });
  });

  it("缺属性时数值是 null、单位默认 °C、名字退回 entity_id", () => {
    const now = readWeatherNow(hassWith({ "weather.home": { state: "sunny", attributes: {} } }), "weather.home");
    expect(now).toMatchObject({ name: "weather.home", temperature: null, humidity: null, windSpeed: null, unit: "°C" });
  });

  it("实体不存在返回 null", () => {
    expect(readWeatherNow(hassWith({}), "weather.home")).toBeNull();
  });

  it("脏数值（字符串 / NaN / Infinity）不当作数字", () => {
    const hass = hassWith({
      "weather.home": { state: "sunny", attributes: { temperature: "21", humidity: Number.NaN, wind_speed: Infinity } }
    });
    expect(readWeatherNow(hass, "weather.home")).toMatchObject({ temperature: null, humidity: null, windSpeed: null });
  });
});

describe("紧凑温度单位", () => {
  it("华氏写 °F，其余（含空值）一律 °C", () => {
    expect(temperatureSymbol("°F")).toBe("°F");
    expect(temperatureSymbol("°C")).toBe("°C");
    expect(temperatureSymbol("")).toBe("°C");
  });
});

describe("天气预报摊平", () => {
  it("认 `{ entity_id: { forecast } }` 形状", () => {
    const days = normalizeForecast({
      "weather.home": {
        forecast: [
          { datetime: "2026-12-06T12:00:00+00:00", condition: "sunny", temperature: 18, templow: 9, precipitation_probability: 10 },
          { datetime: "2026-12-07T12:00:00+00:00", condition: "rainy", temperature: 15, templow: 8 }
        ]
      }
    });
    expect(days).toEqual([
      { datetime: "2026-12-06T12:00:00+00:00", condition: "sunny", high: 18, low: 9, precipitation: 10 },
      { datetime: "2026-12-07T12:00:00+00:00", condition: "rainy", high: 15, low: 8, precipitation: null }
    ]);
  });

  it("认旧版 `{ forecast }` 形状，也认裸数组", () => {
    const row = { datetime: "2026-12-06T12:00:00+00:00", condition: "sunny", temperature: 18 };
    expect(normalizeForecast({ forecast: [row] })).toHaveLength(1);
    expect(normalizeForecast([row])).toHaveLength(1);
  });

  it("丢掉没有 datetime 的脏条目，不抛异常", () => {
    expect(normalizeForecast({ forecast: [{ condition: "sunny" }, null, 3, "x"] })).toEqual([]);
    expect(normalizeForecast(null)).toEqual([]);
    expect(normalizeForecast("nope")).toEqual([]);
    expect(normalizeForecast({ "weather.home": {} })).toEqual([]);
  });

  it("按 limit 截断", () => {
    const forecast = Array.from({ length: 9 }, (_, i) => ({
      datetime: `2026-12-0${i + 1}T12:00:00+00:00`,
      condition: "sunny",
      temperature: i
    }));
    expect(normalizeForecast({ forecast }, 3)).toHaveLength(3);
  });
});

describe("天气预拉拉取", () => {
  it("优先订阅式接口，拿到第一次回调就退订", async () => {
    const seen: Record<string, unknown>[] = [];
    let unsubscribed = 0;
    const hass = hassWithSubscription(
      {},
      async function (this: unknown, callback, subscription) {
        // 故意用 this 上的标记：摘下来直接调用会丢 this，HA 的实现就是这样
        if (!(this && (this as { marker?: string }).marker === "connection")) throw new Error("lost this");
        seen.push(subscription);
        callback({ type: "daily", forecast: [{ datetime: "2026-12-06T12:00:00+00:00", condition: "sunny" }] });
        return () => {
          unsubscribed += 1;
        };
      },
      async () => {
        throw new Error("不该走一次性查询");
      }
    );
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toHaveLength(1);
    expect(seen[0]).toMatchObject({
      type: "weather/subscribe_forecast",
      entity_id: "weather.home",
      forecast_type: "daily"
    });
    expect(unsubscribed).toBe(1);
  });

  it("订阅抛错时退回一次性查询", async () => {
    const hass = hassWithSubscription(
      {},
      async () => {
        throw new Error("unknown command");
      },
      async () => ({ "weather.home": { forecast: [{ datetime: "2026-12-06T12:00:00+00:00" }] } })
    );
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toHaveLength(1);
  });

  it("订阅一直不推时超时退回一次性查询，而不是卡住", async () => {
    const hass = hassWithSubscription(
      {},
      // 订阅成功但永远不回调：真实 HA 掉线时会这样
      async () => () => undefined,
      async () => ({ forecast: [{ datetime: "2026-12-06T12:00:00+00:00" }] })
    );
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toHaveLength(1);
  }, 10_000);

  it("带 forecast_type 拉成功", async () => {
    const seen: Record<string, unknown>[] = [];
    const hass = hassWith({}, async (message) => {
      seen.push(message);
      return { "weather.home": { forecast: [{ datetime: "2026-12-06T12:00:00+00:00", condition: "sunny" }] } };
    });
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: "weather/get_forecasts", entity_id: "weather.home", forecast_type: "daily" });
  });

  it("旧版 HA 不认 forecast_type 时去掉参数重试一次", async () => {
    const seen: Record<string, unknown>[] = [];
    const hass = hassWith({}, async (message) => {
      seen.push(message);
      if ("forecast_type" in message) throw new Error("unknown parameter");
      return { forecast: [{ datetime: "2026-12-06T12:00:00+00:00", condition: "sunny" }] };
    });
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toHaveLength(1);
    expect(seen).toHaveLength(2);
    expect(seen[1]).not.toHaveProperty("forecast_type");
  });

  it("两次都失败返回空数组，不抛", async () => {
    const hass = hassWith({}, async () => {
      throw new Error("boom");
    });
    await expect(fetchWeatherForecast(hass, "weather.home")).resolves.toEqual([]);
  });

  it("没有 callWS 直接返回空", async () => {
    await expect(fetchWeatherForecast({ states: {} }, "weather.home")).resolves.toEqual([]);
  });
});

describe("正在播放", () => {
  it("只收 playing / paused / buffering，其余状态不要", () => {
    const hass = hassWith({
      "media_player.a": { state: "playing", attributes: { friendly_name: "客厅" } },
      "media_player.b": { state: "paused", attributes: { friendly_name: "卧室" } },
      "media_player.c": { state: "buffering", attributes: { friendly_name: "书房" } },
      "media_player.d": { state: "idle", attributes: { friendly_name: "厨房" } },
      "media_player.e": { state: "off", attributes: { friendly_name: "卫生间" } },
      "light.x": { state: "on" }
    });
    expect(listPlayingMedia(hass).map((item) => item.entityId).sort()).toEqual([
      "media_player.a",
      "media_player.b",
      "media_player.c"
    ]);
  });

  it("正在播放的排前面，同状态按名称排", () => {
    const hass = hassWith({
      "media_player.z": { state: "paused", attributes: { friendly_name: "A" } },
      "media_player.y": { state: "playing", attributes: { friendly_name: "B" } },
      "media_player.x": { state: "playing", attributes: { friendly_name: "A" } }
    });
    expect(listPlayingMedia(hass).map((item) => item.entityId)).toEqual([
      "media_player.x",
      "media_player.y",
      "media_player.z"
    ]);
  });

  it("读出曲名 / 艺人 / 专辑 / 封面 / 音量与能力位", () => {
    const hass = hassWith({
      "media_player.a": {
        state: "playing",
        attributes: {
          friendly_name: "客厅音箱",
          media_title: "晴天",
          media_artist: "周杰伦",
          media_album_name: "叶惠美",
          entity_picture: "/api/media_player_proxy/media_player.a",
          volume_level: 0.42,
          supported_features: 1 | 4 | 16 | 32
        }
      }
    });
    expect(listPlayingMedia(hass)[0]).toMatchObject({
      entityId: "media_player.a",
      name: "客厅音箱",
      title: "晴天",
      artist: "周杰伦",
      album: "叶惠美",
      picture: "/api/media_player_proxy/media_player.a",
      playing: true,
      volume: 42,
      canToggle: true,
      canNext: true,
      canPrev: true,
      canVolume: true
    });
  });

  it("缺属性时字段留空、能力强弱不报错", () => {
    const item = listPlayingMedia(hassWith({ "media_player.a": { state: "playing", attributes: {} } }))[0];
    expect(item).toMatchObject({
      name: "media_player.a",
      title: "",
      artist: "",
      album: "",
      picture: null,
      volume: null,
      canToggle: false,
      canNext: false,
      canPrev: false,
      canVolume: false
    });
  });

  it("只有 MEDIA_PLAY 没有 MEDIA_PAUSE 也能切（暂停态要发 media_play）", () => {
    // 16384 = MEDIA_PLAY；这类播放器只能播、不能停，但 toggle 按钮仍然该画
    const item = listPlayingMedia(hassWith({ "media_player.a": { state: "paused", attributes: { supported_features: 16384 } } }))[0];
    expect(item).toMatchObject({ canToggle: true, playing: false });
  });

  it("播放与暂停都没有时 canToggle 为 false（browse / search / group 这类）", () => {
    const item = listPlayingMedia(hassWith({ "media_player.a": { state: "playing", attributes: { supported_features: 4194304 } } }))[0];
    expect(item).toMatchObject({ canToggle: false });
  });

  it("supported_features 是字符串时不认能力位，不抛", () => {
    const item = listPlayingMedia(
      hassWith({ "media_player.a": { state: "playing", attributes: { supported_features: "31" } } })
    )[0];
    expect(item).toMatchObject({ canToggle: false, canVolume: false });
  });

  it("按 limit 截断", () => {
    const states: Record<string, State> = {};
    for (let i = 0; i < 9; i += 1) states[`media_player.p${i}`] = { state: "playing", attributes: {} };
    expect(listPlayingMedia(hassWith(states), 4)).toHaveLength(4);
  });
});

describe("摄像头", () => {
  it("快照地址带 token 与破缓存戳，entity_id 编码", () => {
    expect(cameraSnapshotUrl("camera.front_door", "tok", 123)).toBe("/api/camera_proxy/camera.front_door?token=tok&_t=123");
    expect(cameraSnapshotUrl("camera.a b", null, 1)).toBe("/api/camera_proxy/camera.a%20b?_t=1");
  });

  it("token 取实体属性 access_token，缺失时返回 null", () => {
    expect(cameraTokenOf({ attributes: { access_token: "abc" } })).toBe("abc");
    expect(cameraTokenOf({ attributes: { access_token: "" } })).toBeNull();
    expect(cameraTokenOf({ attributes: {} })).toBeNull();
    expect(cameraTokenOf({})).toBeNull();
    expect(cameraTokenOf(undefined)).toBeNull();
  });

  it("列出可用摄像头，失联的跳过", () => {
    const hass = hassWith({
      "camera.b": { state: "idle", attributes: { friendly_name: "门厅", access_token: "tok-b" } },
      "camera.a": { state: "recording", attributes: { friendly_name: "客厅", access_token: "tok-a" } },
      "camera.c": { state: "unavailable", attributes: { friendly_name: "车库" } },
      "light.x": { state: "on" }
    });
    // 按名称排：客厅（camera.a）在门厅（camera.b）前；车库失联被跳过
    expect(listCameras(hass, 7).map((item) => item.entityId)).toEqual(["camera.a", "camera.b"]);
    expect(listCameras(hass, 7)[0]?.src).toBe("/api/camera_proxy/camera.a?token=tok-a&_t=7");
  });

  it("按 limit 截断", () => {
    const states: Record<string, State> = {};
    for (let i = 0; i < 9; i += 1) states[`camera.c${i}`] = { state: "idle", attributes: {} };
    expect(listCameras(hassWith(states), 1, 3)).toHaveLength(3);
  });
});

describe("能源", () => {
  it("只认 device_class 为 power / energy 的传感器", () => {
    const hass = hassWith({
      "sensor.power": { state: "320", attributes: { device_class: "power", friendly_name: "整机功率", unit_of_measurement: "W" } },
      "sensor.energy": { state: "12.5", attributes: { device_class: "energy", friendly_name: "今日用电", unit_of_measurement: "kWh" } },
      "sensor.temp": { state: "21", attributes: { device_class: "temperature" } },
      "sensor.no_class": { state: "5", attributes: {} }
    });
    expect(listEnergySensors(hass).map((item) => item.entityId)).toEqual(["sensor.power", "sensor.energy"]);
  });

  it("功率排前面，同类里数值大的在前", () => {
    const hass = hassWith({
      "sensor.e1": { state: "1", attributes: { device_class: "energy" } },
      "sensor.e2": { state: "9", attributes: { device_class: "energy" } },
      "sensor.p1": { state: "100", attributes: { device_class: "power" } },
      "sensor.p2": { state: "900", attributes: { device_class: "power" } }
    });
    expect(listEnergySensors(hass).map((item) => item.entityId)).toEqual([
      "sensor.p2",
      "sensor.p1",
      "sensor.e2",
      "sensor.e1"
    ]);
  });

  it("非数字状态（unknown / 空）跳过", () => {
    const hass = hassWith({
      "sensor.a": { state: "unknown", attributes: { device_class: "power" } },
      "sensor.b": { state: "", attributes: { device_class: "power" } },
      "sensor.c": { state: "42", attributes: { device_class: "power" } }
    });
    expect(listEnergySensors(hass).map((item) => item.entityId)).toEqual(["sensor.c"]);
  });

  it("按 limit 截断", () => {
    const states: Record<string, State> = {};
    for (let i = 0; i < 12; i += 1) states[`sensor.p${i}`] = { state: String(i), attributes: { device_class: "power" } };
    expect(listEnergySensors(hassWith(states), 5)).toHaveLength(5);
  });
});

describe("今日能耗", () => {
  it("把 change 增量加总", async () => {
    const seen: Record<string, unknown>[] = [];
    const hass = hassWith({}, async (message) => {
      seen.push(message);
      return {
        "sensor.energy": [{ change: 1.5 }, { change: 2.25 }, { change: null }],
        "sensor.other": [{ change: 0.25 }]
      };
    });
    await expect(fetchEnergyToday(hass, ["sensor.energy", "sensor.other"])).resolves.toBe(4);
    expect(seen[0]).toMatchObject({
      type: "recorder/statistics_during_period",
      period: "hour",
      types: ["change"],
      statistic_ids: ["sensor.energy", "sensor.other"]
    });
  });

  it("没有任何 change 数值时返回 null（不是 0）", async () => {
    const hass = hassWith({}, async () => ({ "sensor.energy": [{ change: null }] }));
    await expect(fetchEnergyToday(hass, ["sensor.energy"])).resolves.toBeNull();
  });

  it("返回形状不对时不抛，返回 null", async () => {
    await expect(fetchEnergyToday(hassWith({}, async () => null), ["sensor.a"])).resolves.toBeNull();
    await expect(fetchEnergyToday(hassWith({}, async () => ({ a: "x" })), ["sensor.a"])).resolves.toBeNull();
  });

  it("请求抛错返回 null", async () => {
    const hass = hassWith({}, async () => {
      throw new Error("recorder 未启用");
    });
    await expect(fetchEnergyToday(hass, ["sensor.a"])).resolves.toBeNull();
  });

  it("没有 callWS 或没有实体 id 直接返回 null", async () => {
    await expect(fetchEnergyToday({ states: {} }, ["sensor.a"])).resolves.toBeNull();
    await expect(fetchEnergyToday(hassWith({}, async () => ({})), [])).resolves.toBeNull();
  });
});

describe("历史事件", () => {
  it("读出事件并按时间倒序", async () => {
    const hass = hassWith({}, async () => [
      { when: "2026-12-05T10:00:00+00:00", name: "客厅灯", message: "打开", entity_id: "light.living", state: "on" },
      { when: "2026-12-05T11:00:00+00:00", name: "门锁", message: "上锁", entity_id: "lock.front", state: "locked" }
    ]);
    const events = await fetchRecentEvents(hass);
    expect(events.map((event) => event.entityId)).toEqual(["lock.front", "light.living"]);
    expect(events[0]).toMatchObject({ name: "门锁", message: "上锁", state: "locked" });
  });

  it("丢掉没有 when 的脏条目", async () => {
    const hass = hassWith({}, async () => [{ name: "x" }, null, 5, { when: "2026-12-05T10:00:00+00:00" }]);
    await expect(fetchRecentEvents(hass)).resolves.toEqual([
      { when: "2026-12-05T10:00:00+00:00", name: "", message: "", entityId: null, state: null }
    ]);
  });

  it("按 limit 截断（截的是最新的）", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      when: `2026-12-05T${String(i).padStart(2, "0")}:00:00+00:00`,
      name: `e${i}`
    }));
    const events = await fetchRecentEvents(hassWith({}, async () => rows), 6, 3);
    expect(events.map((event) => event.name)).toEqual(["e11", "e10", "e9"]);
  });

  it("返回不是数组或抛错时返回空数组", async () => {
    await expect(fetchRecentEvents(hassWith({}, async () => ({ nope: 1 })))).resolves.toEqual([]);
    await expect(
      fetchRecentEvents(
        hassWith({}, async () => {
          throw new Error("logbook 未启用");
        })
      )
    ).resolves.toEqual([]);
    await expect(fetchRecentEvents({ states: {} })).resolves.toEqual([]);
  });

  it("时间窗是往回推 hours 小时", async () => {
    const seen: Record<string, unknown>[] = [];
    await fetchRecentEvents(
      hassWith({}, async (message) => {
        seen.push(message);
        return [];
      }),
      2
    );
    const start = new Date(String(seen[0]?.start_time));
    const end = new Date(String(seen[0]?.end_time));
    expect(Math.round((end.getTime() - start.getTime()) / 3600_000)).toBe(2);
  });
});
