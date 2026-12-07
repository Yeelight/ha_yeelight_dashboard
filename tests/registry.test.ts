import { describe, expect, it } from "vitest";

import { buildRegistryIndex } from "../src/domain/home/registry";
import { entity, hass } from "./fixtures";

describe("registry index", () => {
  it("uses registry platform and device metadata without friendly-name heuristics", () => {
    const ha = hass(
      {
        "light.named_like_yeelight": entity("light.named_like_yeelight", "on", { friendly_name: "Yeelight fake" }),
        "light.real": entity("light.real", "on")
      },
      {
        devices: [{ id: "device-1", manufacturer: "Yeelight" }],
        entities: [
          { entity_id: "light.named_like_yeelight", platform: "mqtt" },
          { entity_id: "light.real", platform: "yeelight_pro", device_id: "device-1" }
        ]
      }
    );
    const index = buildRegistryIndex(ha, {
      areas: [],
      floors: [],
      labels: [],
      devices: [{ id: "device-1", manufacturer: "Yeelight" }],
      entities: [
        { entity_id: "light.named_like_yeelight", platform: "mqtt" },
        { entity_id: "light.real", platform: "yeelight_pro", device_id: "device-1" }
      ]
    });
    expect(index.yeelightEntities).toEqual(["light.real"]);
  });

  it("classifies entities from the Lucore Gateway integration as Yeelight", () => {
    // 网关代管的子设备：厂商 / 型号是第三方品牌的，实体注册表里只有平台域名能说明它来自自家网关。
    const registry = {
      areas: [],
      floors: [],
      labels: [],
      devices: [
        { id: "gateway-1", manufacturer: "Yeelight", model: "Lucore Gateway" },
        { id: "sub-1", manufacturer: "Other Brand", model: "Spot X", via_device_id: "gateway-1" }
      ],
      entities: [
        { entity_id: "light.gateway_led", platform: "lucore_gateway", device_id: "gateway-1" },
        { entity_id: "light.spot", platform: "lucore_gateway", device_id: "sub-1" },
        { entity_id: "light.zigbee_usb", platform: "zha", device_id: "sub-1" },
        { entity_id: "light.same_name", platform: "lucore_gateway_v2" }
      ]
    };
    const ha = hass(
      {
        "light.gateway_led": entity("light.gateway_led", "on"),
        "light.spot": entity("light.spot", "on"),
        "light.zigbee_usb": entity("light.zigbee_usb", "on"),
        "light.same_name": entity("light.same_name", "on")
      },
      registry
    );
    const index = buildRegistryIndex(ha, registry);
    // 平台域名要整串相等：lucore_gateway_v2 这类前缀相同的域名不沾光。
    expect(index.yeelightEntities).toEqual(["light.gateway_led", "light.spot"]);
  });
});
