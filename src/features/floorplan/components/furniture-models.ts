/**
 * 3D 家具的程序化建模：每个品类一组基础几何体拼出可识别的外形。
 *
 * 为什么不用 GLB 模型库：一个带贴图的 GLB 动辄几百 KB，
 * 30 件家具就是十几 MB，而户型图是要在平板/手机上秒开的卡片。
 * 程序化几何用几十行代码就能把"床/沙发/冰箱/马桶"做出可辨识轮廓，
 * 传输成本是零，还能跟着主题色变。
 *
 * 每个 builder 返回若干"零件"，由调用方统一做材质/描边/阴影，
 * 这样建模和渲染分离：改材质不用动模型，改模型不用碰光照。
 */
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type Material
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/** 一个可渲染零件：几何 + 局部位置 + 用哪种材质槽。 */
export type Part = {
  geometry: BufferGeometry;
  /** 位置（米，相对家具自身原点；y=0 是地面） */
  position: [number, number, number];
  /** 材质槽：决定用哪档颜色 */
  slot: MaterialSlot;
  /** 绕 y 轴旋转（弧度，可选） */
  rotationY?: number;
  /** 绕 x 轴旋转（弧度，可选，用于躺倒的圆柱等） */
  rotationX?: number;
  /** 绕 z 轴旋转（弧度，可选，用于横放的电机/灯管等） */
  rotationZ?: number;
  /**
   * 帘布类零件：开合时沿 axis 围绕 origin 缩放——窗帘横向收向两端、卷帘 / 百叶向上卷起。
   * 顶盒、轨道、辊轴等固定件不标，帘布才不是整扇一起缩。
   */
  cloth?: { axis: "x" | "y"; origin: [number, number, number] };
  /** 旋转件（扇叶）：绕自身 axis 持续转动，由宿主在设备开着时驱动动画帧。 */
  spin?: "x" | "y" | "z";
};

/**
 * 材质槽。
 * - body：家具主体（柜体、床架），实际颜色由目录的 finish 决定
 * - soft：软装（床垫、沙发座、枕）
 * - accent：点缀（把手、把手槽、屏幕、水龙头）
 * - glass：玻璃/屏幕（暗色反光）
 * - leaf：植物叶冠（绿植/树/绿篱），与木器拉开色相才像植物
 * - metal：金属结构件（栏杆/柱/太阳能板框/停车桩），高金属度冷灰
 * - water：水面（泳池/鱼缸），半透明蓝
 */
export type MaterialSlot = "body" | "soft" | "accent" | "glass" | "leaf" | "metal" | "water";

/** 建模上下文：家具外包尺寸与高度。 */
export type ModelSize = {
  /** 宽（x） */
  width: number;
  /** 深（z） */
  depth: number;
  /** 高（y） */
  height: number;
};

/**
 * 圆角盒：家具零件的基础几何。
 *
 * 直角盒子在斜光下只有三条硬边明暗，拼出来一眼是"积木"；
 * 圆角让边缘出现一条细高光带，同样是盒子但读起来是"成型家具"。
 * 圆角半径按最小边取，太大会把薄板（台面、屏）吃掉。
 * 段数给 2 —— 4 段以上肉眼无差但顶点数翻倍，30 件家具会明显拖慢首帧。
 */
export const box = (w: number, h: number, d: number): BufferGeometry => {
  const width = Math.max(0.01, w);
  const height = Math.max(0.01, h);
  const depth = Math.max(0.01, d);
  const radius = Math.min(width, height, depth) * 0.12;
  // 半径过小时（薄板）退化成直角盒，避免圆角把厚度吃掉一半
  if (radius < 0.004) return new BoxGeometry(width, height, depth);
  return new RoundedBoxGeometry(width, height, depth, 2, radius);
};
export const cyl = (r: number, h: number, segments = 12): BufferGeometry => new CylinderGeometry(r, r, Math.max(0.01, h), segments);
export const sph = (r: number, segments = 12): BufferGeometry => new SphereGeometry(r, segments, Math.max(6, segments / 2));

/**
 * 床：床架 + 床垫 + 床头板 + 两只枕头 + 被子压边。
 *
 * 真实的床看起来"像床"，靠的是软硬两层高度差和枕头；
 * 单个盒子无论怎么调色都只是块砖。
 */
export function bedModel({ width, depth, height }: ModelSize, single: boolean): Part[] {
  const frameH = height * 0.32;
  const mattressH = height * 0.36;
  const parts: Part[] = [];

  parts.push({ geometry: box(width, frameH, depth), position: [0, frameH / 2, 0], slot: "body" });

  // 床垫比床架略小一圈，侧面能看出两层
  const mattressW = width * 0.94;
  const mattressD = depth * 0.92;
  parts.push({ geometry: box(mattressW, mattressH, mattressD), position: [0, frameH + mattressH / 2, 0], slot: "soft" });

  // 床头板：贴着 -z 端（旋转基准里床"朝上"是 -z）
  const headH = height * 0.9;
  parts.push({ geometry: box(width, headH, depth * 0.07), position: [0, headH / 2, -depth / 2 + depth * 0.035], slot: "body" });

  // 枕头：单人一只、双人两只
  const pillowH = mattressH * 0.42;
  const pillowY = frameH + mattressH + pillowH / 2;
  const pillowD = depth * 0.16;
  const pillowZ = -depth / 2 + depth * 0.16;
  if (single) {
    parts.push({ geometry: box(mattressW * 0.62, pillowH, pillowD), position: [0, pillowY, pillowZ], slot: "soft" });
  } else {
    const pw = mattressW * 0.4;
    parts.push({ geometry: box(pw, pillowH, pillowD), position: [-mattressW * 0.24, pillowY, pillowZ], slot: "soft" });
    parts.push({ geometry: box(pw, pillowH, pillowD), position: [mattressW * 0.24, pillowY, pillowZ], slot: "soft" });
  }

  // 被子：盖住床尾 60%，比床垫高一点点，视觉上立刻"有层次"
  const quiltH = mattressH * 0.22;
  parts.push({
    geometry: box(mattressW * 0.98, quiltH, mattressD * 0.6),
    position: [0, frameH + mattressH + quiltH / 2, mattressD * 0.18],
    slot: "soft"
  });

  return parts;
}

/** 沙发：座箱 + 座垫 + 靠背 + 两侧扶手（扶手是沙发最好认的特征）。 */
export function sofaModel({ width, depth, height }: ModelSize, armchair: boolean): Part[] {
  const seatH = height * 0.42;
  const backH = height * 0.52;
  const armW = width * (armchair ? 0.1 : 0.08);
  const armH = height * 0.58;
  const parts: Part[] = [];

  // 座箱：比整体窄，给扶手让位
  parts.push({ geometry: box(width - armW * 2, seatH, depth), position: [0, seatH / 2, 0], slot: "body" });

  // 座垫：比座箱小一圈，做出"软垫嵌在框里"的层次
  const cushionW = Math.max(0.15, width - armW * 2 - width * 0.06);
  parts.push({ geometry: box(cushionW, seatH * 0.3, depth * 0.84), position: [0, seatH + seatH * 0.15, depth * 0.04], slot: "soft" });

  // 靠背
  parts.push({
    geometry: box(width - armW * 2, backH, depth * 0.2),
    position: [0, seatH + backH / 2, -depth / 2 + depth * 0.1],
    slot: "soft"
  });

  // 扶手
  for (const sign of [-1, 1]) {
    parts.push({
      geometry: box(armW, armH, depth),
      position: [sign * (width / 2 - armW / 2), armH / 2, 0],
      slot: "body"
    });
  }

  return parts;
}

/** 椅子/凳子：座面 + 四条腿（凳子用细腿，椅子加靠背）。 */
export function chairModel({ width, depth, height }: ModelSize, withBack: boolean): Part[] {
  const seatH = height * 0.55;
  const legW = Math.min(width, depth) * 0.08;
  const parts: Part[] = [];

  parts.push({ geometry: box(width, height * 0.08, depth), position: [0, seatH, 0], slot: "body" });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push({
        geometry: box(legW, seatH, legW),
        position: [sx * (width / 2 - legW), seatH / 2, sz * (depth / 2 - legW)],
        slot: "body"
      });
    }
  }

  if (withBack) {
    parts.push({
      geometry: box(width, height * 0.42, depth * 0.09),
      position: [0, seatH + height * 0.21, -depth / 2 + depth * 0.05],
      slot: "body"
    });
  }

  return parts;
}

/** 桌：台面 + 四条腿。桌面够厚才不像纸片。 */
export function tableModel({ width, depth, height }: ModelSize): Part[] {
  const topH = Math.max(0.04, height * 0.06);
  const legW = Math.min(width, depth) * 0.06;
  const parts: Part[] = [];

  parts.push({ geometry: box(width, topH, depth), position: [0, height - topH / 2, 0], slot: "body" });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push({
        geometry: box(legW, height - topH, legW),
        position: [sx * (width / 2 - legW * 1.2), (height - topH) / 2, sz * (depth / 2 - legW * 1.2)],
        slot: "body"
      });
    }
  }

  return parts;
}

/** 柜类：柜体 + 分隔缝 + 把手。分隔线是"这是柜子"最直接的信号。 */
export function cabinetModel({ width, depth, height }: ModelSize, doors: number, tall: boolean): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });

  // 门缝：用极薄的内凹条表现，比画线更立体
  const gapW = Math.max(0.006, width * 0.006);
  const gapD = depth * 0.02;
  for (let i = 1; i < doors; i += 1) {
    const x = -width / 2 + (width * i) / doors;
    parts.push({ geometry: box(gapW, height * 0.9, gapD), position: [x, height / 2, depth / 2], slot: "accent" });
  }

  // 把手：每扇门一枚，横把手
  const handleW = Math.min(0.12, width / doors * 0.4);
  const handleY = tall ? height * 0.52 : height * 0.62;
  for (let i = 0; i < doors; i += 1) {
    const x = -width / 2 + (width * (i + 0.5)) / doors;
    parts.push({ geometry: box(handleW, handleW * 0.22, gapD * 2), position: [x, handleY, depth / 2 + gapD], slot: "accent" });
  }

  return parts;
}

/** 冰箱：箱体 + 上下两门 + 门缝 + 竖把手。 */
export function fridgeModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });

  // 冷藏/冷冻分界缝
  parts.push({ geometry: box(width * 0.98, Math.max(0.008, height * 0.006), depth * 0.03), position: [0, height * 0.62, depth / 2], slot: "accent" });

  // 竖向把手（右侧）
  parts.push({ geometry: box(width * 0.05, height * 0.16, depth * 0.06), position: [width * 0.36, height * 0.78, depth / 2 + depth * 0.02], slot: "accent" });
  parts.push({ geometry: box(width * 0.05, height * 0.12, depth * 0.06), position: [width * 0.36, height * 0.42, depth / 2 + depth * 0.02], slot: "accent" });

  return parts;
}

/** 洗衣机：箱体 + 圆形舱门 + 控制面板。圆形舱门是辨别关键。 */
export function washerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });

  // 舱门：圆柱躺倒，贴在 +z 面
  const drumR = Math.min(width, height) * 0.3;
  parts.push({
    geometry: cyl(drumR, depth * 0.08, 20),
    position: [0, height * 0.46, depth / 2],
    rotationX: Math.PI / 2,
    slot: "glass"
  });
  // 舱门玻璃芯
  parts.push({
    geometry: cyl(drumR * 0.62, depth * 0.1, 16),
    position: [0, height * 0.46, depth / 2 + depth * 0.01],
    rotationX: Math.PI / 2,
    slot: "accent"
  });

  // 顶部控制面板
  parts.push({ geometry: box(width * 0.9, height * 0.08, depth * 0.2), position: [0, height * 0.94, depth * 0.36], slot: "accent" });

  return parts;
}

/** 灶台：台面 + 两个灶头 + 旋钮。 */
export function stoveModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const topH = Math.max(0.03, height * 0.05);
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  parts.push({ geometry: box(width * 1.02, topH, depth * 1.02), position: [0, height + topH / 2, 0], slot: "accent" });

  // 灶头：两个扁圆柱
  const burnerR = Math.min(width, depth) * 0.19;
  for (const sign of [-1, 1]) {
    parts.push({
      geometry: cyl(burnerR, topH * 0.7, 16),
      position: [sign * width * 0.24, height + topH, 0],
      slot: "glass"
    });
  }

  return parts;
}

/** 电视：薄屏 + 底座 + 支架。挂在电视柜上时高度由 mountHeight 决定。 */
export function tvModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const screenH = Math.min(height * 0.9, width * 0.56);
  const screenY = height * 0.52;

  // 屏幕本体（薄板）
  parts.push({ geometry: box(width, screenH, Math.max(0.03, depth)), position: [0, screenY, 0], slot: "glass" });
  // 边框一圈（比屏幕略大略薄，形成黑边）
  parts.push({ geometry: box(width * 1.02, screenH * 1.03, Math.max(0.02, depth * 0.6)), position: [0, screenY, -Math.max(0.02, depth * 0.3)], slot: "accent" });

  // 底座与立柱
  if (height > screenH * 1.1) {
    parts.push({ geometry: box(width * 0.22, height - screenH * 0.5, depth * 0.5), position: [0, (height - screenH * 0.5) / 2, 0], slot: "body" });
    parts.push({ geometry: box(width * 0.5, Math.max(0.02, height * 0.02), depth * 0.9), position: [0, Math.max(0.01, height * 0.01), 0], slot: "body" });
  }

  return parts;
}

/** 马桶：底座 + 便盆 + 水箱 + 马桶盖。 */
export function toiletModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const tankH = height * 0.42;
  const bowlH = height * 0.4;

  // 水箱贴 -z（靠墙）
  parts.push({ geometry: box(width, tankH, depth * 0.34), position: [0, height - tankH / 2, -depth / 2 + depth * 0.17], slot: "body" });
  // 便盆：略窄于底座，用圆柱表现坐便弧度
  parts.push({
    geometry: cyl(width * 0.42, bowlH, 16),
    position: [0, bowlH / 2, depth * 0.06],
    slot: "body"
  });
  // 座圈
  parts.push({
    geometry: cyl(width * 0.46, Math.max(0.02, height * 0.04), 16),
    position: [0, bowlH + height * 0.02, depth * 0.06],
    slot: "soft"
  });
  // 底座
  parts.push({ geometry: box(width * 0.55, bowlH * 0.5, depth * 0.4), position: [0, bowlH * 0.25, depth * 0.06], slot: "body" });

  return parts;
}

/** 浴缸：外缸 + 内凹水面 + 龙头。 */
export function bathtubModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const rim = Math.max(0.05, Math.min(width, depth) * 0.09);

  // 外缸：做成"浴缸壁"——四条边框 + 底板，中间留出内腔
  parts.push({ geometry: box(width, height, rim), position: [0, height / 2, depth / 2 - rim / 2], slot: "body" });
  parts.push({ geometry: box(width, height, rim), position: [0, height / 2, -depth / 2 + rim / 2], slot: "body" });
  parts.push({ geometry: box(rim, height, depth - rim * 2), position: [width / 2 - rim / 2, height / 2, 0], slot: "body" });
  parts.push({ geometry: box(rim, height, depth - rim * 2), position: [-width / 2 + rim / 2, height / 2, 0], slot: "body" });
  parts.push({ geometry: box(width, rim * 0.5, depth), position: [0, rim * 0.25, 0], slot: "body" });
  // 水面
  parts.push({
    geometry: box(width - rim * 2, Math.max(0.01, height * 0.06), depth - rim * 2),
    position: [0, height * 0.72, 0],
    slot: "glass"
  });
  // 龙头
  parts.push({ geometry: box(width * 0.09, height * 0.28, width * 0.09), position: [0, height * 0.86, -depth * 0.36], slot: "accent" });

  return parts;
}

/** 洗手台：台面 + 盆 + 龙头 + 柜体。 */
export function sinkModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const topH = Math.max(0.04, height * 0.06);

  parts.push({ geometry: box(width, height * 0.7, depth), position: [0, height * 0.35, 0], slot: "body" });
  parts.push({ geometry: box(width * 1.02, topH, depth * 1.02), position: [0, height * 0.7 + topH / 2, 0], slot: "accent" });

  // 盆：圆碗
  parts.push({ geometry: cyl(Math.min(width, depth) * 0.3, Math.max(0.02, height * 0.04), 20), position: [0, height * 0.72, depth * 0.08], slot: "soft" });
  // 龙头
  parts.push({ geometry: box(width * 0.05, height * 0.16, width * 0.05), position: [0, height * 0.78, -depth * 0.3], slot: "accent" });

  return parts;
}

/** 地毯：极扁的圆角板，贴地。 */
export function rugModel({ width, depth }: ModelSize): Part[] {
  return [{ geometry: box(width, 0.015, depth), position: [0, 0.008, 0], slot: "soft" }];
}

/** 挂画/镜子：贴墙薄板 + 框。 */
export function paintingModel({ width, height, depth }: ModelSize, isMirror: boolean): Part[] {
  const frame = Math.max(0.02, Math.min(width, height) * 0.05);
  const parts: Part[] = [];
  // 画框
  parts.push({ geometry: box(width, height, Math.max(0.02, depth)), position: [0, 0, 0], slot: "body" });
  // 画面（略内缩）
  parts.push({
    geometry: box(width - frame * 2, height - frame * 2, Math.max(0.01, depth * 0.5)),
    position: [0, 0, Math.max(0.01, depth * 0.3)],
    slot: isMirror ? "glass" : "soft"
  });
  return parts;
}

/** 绿植：盆 + 土 + 叶团（多球堆叠，比单个球自然）。盆占 height 的固定比例，叶团按 height 竖向拉伸，heightM 改的是整棵 plant 的高度。 */
export function plantModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const potH = height * 0.28;
  const potR = Math.min(width, height * 0.5) * 0.42;

  parts.push({ geometry: cyl(potR, potH, 14), position: [0, potH / 2, 0], slot: "body" });
  parts.push({ geometry: cyl(potR * 0.88, potH * 0.14, 14), position: [0, potH * 0.94, 0], slot: "accent" });

  // 叶团：主球 + 三个偏置球。宽窄由盆宽决定，高矮按「盆口到 height」整体竖向拉伸（stretch），
  // 所以叶团顶恰好落在 height 上，heightM 拉高多少整棵 plant 就高多少
  const leafR = Math.max(potR * 1.1, width * 0.3);
  const leafY = leafR * 0.8;
  const stretch = Math.max(0.2, (height - potH) / (leafR * 2));
  const leaf = (radius: number, at: [number, number, number]): Part => {
    const geometry = sph(radius);
    geometry.scale(1, stretch, 1);
    return { geometry, position: [at[0], potH + at[1] * stretch, at[2]], slot: "soft" };
  };
  parts.push(leaf(leafR, [0, leafY, 0]));
  parts.push(leaf(leafR * 0.72, [leafR * 0.7, leafY - leafR * 0.25, leafR * 0.3]));
  parts.push(leaf(leafR * 0.66, [-leafR * 0.66, leafY - leafR * 0.1, -leafR * 0.24]));
  parts.push(leaf(leafR * 0.58, [leafR * 0.14, leafY + leafR * 0.62, -leafR * 0.3]));

  return parts;
}

/** 空调：壁挂薄箱 + 出风口 + 显示屏。 */
export function airConditionerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, 0, 0], slot: "body" });
  // 出风口（下方一条深色）
  parts.push({ geometry: box(width * 0.9, height * 0.2, depth * 0.4), position: [0, -height * 0.34, depth * 0.32], slot: "glass" });
  // 指示灯
  parts.push({ geometry: box(width * 0.04, height * 0.06, depth * 0.1), position: [width * 0.34, height * 0.18, depth * 0.52], slot: "accent" });
  return parts;
}

/** 油烟机：罩体 + 管道。 */
export function rangeHoodModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height * 0.6, depth), position: [0, -height * 0.2, 0], slot: "body" });
  parts.push({ geometry: box(width * 0.45, height * 0.4, depth * 0.7), position: [0, height * 0.3, -depth * 0.15], slot: "accent" });
  return parts;
}

/** 微波炉/小家电：箱体 + 门 + 控制区。 */
export function microwaveModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, 0, 0], slot: "body" });
  // 门（玻璃）
  parts.push({ geometry: box(width * 0.66, height * 0.78, depth * 0.08), position: [-width * 0.14, 0, depth * 0.5], slot: "glass" });
  // 控制区
  parts.push({ geometry: box(width * 0.24, height * 0.7, depth * 0.06), position: [width * 0.36, 0, depth * 0.5], slot: "accent" });
  return parts;
}

/** 鞋柜：矮柜带分格。 */
export function shoeCabinetModel(size: ModelSize): Part[] {
  return cabinetModel(size, 3, false);
}

/** 床头柜：矮柜带抽屉缝。 */
export function nightstandModel(size: ModelSize): Part[] {
  return cabinetModel(size, 2, false);
}

/** 风扇：底座 + 立柱 + 朝前的护罩圈 + 三片扇叶（扇叶是旋转件，开着时由宿主驱动转动）。 */
export function fanModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const poleR = Math.max(0.02, width * 0.06);
  const headY = height * 0.82;
  const headR = width * 0.44;
  parts.push({ geometry: cyl(width * 0.28, 0.04, 16), position: [0, 0.02, 0], slot: "body" });
  parts.push({ geometry: cyl(poleR, Math.max(0.04, headY - 0.06), 10), position: [0, (headY - 0.06) / 2 + 0.04, 0], slot: "accent" });
  // 护罩：立在 xy 平面、朝前（法线 z）的一圈，不转
  parts.push({ geometry: new TorusGeometry(headR, Math.max(0.008, headR * 0.05), 6, 24), position: [0, headY, 0], slot: "metal" });
  // 背盘：挡住扇叶后方，让扇叶有个"背景"
  parts.push({ geometry: cyl(headR * 0.96, 0.025, 20), position: [0, headY, -0.02], rotationX: Math.PI / 2, slot: "body" });
  // 三片扇叶：各自在 geometry 里先向外偏再绕 z 转开 120°，零件位置就是转轴中心（扇头中心）
  for (let index = 0; index < 3; index += 1) {
    const blade = box(headR * 0.9, headR * 0.32, 0.012);
    blade.translate(headR * 0.5, 0, 0);
    blade.rotateZ((index * Math.PI * 2) / 3);
    parts.push({ geometry: blade, position: [0, headY, 0.008], slot: "accent", spin: "z" });
  }
  return parts;
}

/** 扫地机：扁圆柱。 */
export function vacuumModel({ width, height }: ModelSize): Part[] {
  return [
    { geometry: cyl(width * 0.5, height, 20), position: [0, height / 2, 0], slot: "body" },
    { geometry: cyl(width * 0.16, height * 1.05, 12), position: [0, height * 0.52, -width * 0.1], slot: "accent" }
  ];
}

/** 通用兜底：盒子。 */
export function genericModel({ width, depth, height }: ModelSize): Part[] {
  return [{ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" }];
}

/** 家具建模入口：按品类分派到具体 builder。 */
export function buildFurnitureParts(type: string, size: ModelSize): Part[] {
  switch (type) {
    case "bed":
      return bedModel(size, false);
    case "bed-single":
    case "crib":
      return bedModel(size, true);
    case "sofa":
      return sofaModel(size, false);
    case "armchair":
      return sofaModel(size, true);
    case "chair":
      return chairModel(size, true);
    case "stool":
      return chairModel(size, false);
    case "table":
    case "desk":
    case "coffee-table":
    case "counter":
      return tableModel(size);
    case "cabinet":
      return cabinetModel(size, 2, false);
    case "wardrobe":
      return cabinetModel(size, 2, true);
    case "bookshelf":
      return cabinetModel(size, 4, true);
    case "tv-stand":
      return cabinetModel(size, 3, false);
    case "shoe-cabinet":
      return shoeCabinetModel(size);
    case "nightstand":
      return nightstandModel(size);
    case "fridge":
      return fridgeModel(size);
    case "washer":
    case "dishwasher":
      return washerModel(size);
    case "stove":
      return stoveModel(size);
    case "range-hood":
      return rangeHoodModel(size);
    case "microwave":
      return microwaveModel(size);
    case "air-conditioner":
      return airConditionerModel(size);
    case "tv":
      return tvModel(size);
    case "vacuum":
      return vacuumModel(size);
    case "toilet":
      return toiletModel(size);
    case "bathtub":
      return bathtubModel(size);
    case "sink":
      return sinkModel(size);
    case "plant":
      return plantModel(size);
    case "rug":
      return rugModel(size);
    case "painting":
      return paintingModel(size, false);
    case "mirror":
      return paintingModel(size, true);
    case "fan":
      return fanModel(size);
    default:
      return genericModel(size);
  }
}

/**
 * 把零件装配成 Group。
 *
 * 材质由调用方传入：同一槽位在不同家具上可能是不同颜色
 * （沙发软垫和床软垫可以同色，但地毯要和地板拉开），所以不在建模层定色。
 */
export function assembleParts(parts: Part[], materials: Record<MaterialSlot, Material>): Group {
  const group = new Group();
  for (const part of parts) {
    const mesh = new Mesh(part.geometry, materials[part.slot]);
    // 地毯这类贴地件不投影，否则会在自己身下压出一圈黑影
    const isFlat =
      part.position[1] < 0.03 &&
      (part.geometry.type === "BoxGeometry" || part.geometry.type === "RoundedBoxGeometry");
    mesh.castShadow = !isFlat;
    mesh.receiveShadow = true;
    if (part.spin) {
      // 旋转件单独成组、以零件位置为转轴中心：宿主只转这个组，零件自己不带偏移
      const spinner = new Group();
      spinner.position.set(part.position[0], part.position[1], part.position[2]);
      if (part.rotationY) spinner.rotation.y = part.rotationY;
      if (part.rotationX) spinner.rotation.x = part.rotationX;
      if (part.rotationZ) spinner.rotation.z = part.rotationZ;
      spinner.userData.spin = part.spin;
      spinner.add(mesh);
      group.add(spinner);
      continue;
    }
    mesh.position.set(part.position[0], part.position[1], part.position[2]);
    if (part.rotationY) mesh.rotation.y = part.rotationY;
    if (part.rotationX) mesh.rotation.x = part.rotationX;
    if (part.rotationZ) mesh.rotation.z = part.rotationZ;
    if (part.cloth) {
      mesh.userData.cloth = part.cloth;
      mesh.userData.basePosition = [part.position[0], part.position[1], part.position[2]];
    }
    group.add(mesh);
  }
  return group;
}

/** 吊灯/壁灯的吊线或支臂：从天花板垂到灯体，缺了它就"悬在空中"。 */
export function pendantCord(cordLength: number): { geometry: BufferGeometry; position: [number, number, number] } {
  return {
    geometry: new CylinderGeometry(0.006, 0.006, Math.max(0.02, cordLength), 6),
    position: [0, cordLength / 2, 0]
  };
}

/**
 * 灯罩几何：按灯具形状给不同外形。
 * `height` 是灯罩的竖向尺寸（= 灯具的「自身高度」，缺省值见 domain 的 defaultLightShadeHeight），
 * 落地尺寸由 width / depth 决定；球形灯罩竖向拉伸成椭球，占地不变。
 */
export function lightShadeGeometry(
  shape: string,
  size: { width: number; depth: number; height: number }
): BufferGeometry {
  const r = Math.min(size.width, size.depth) / 2;
  const height = Math.max(0.01, size.height);
  switch (shape) {
    case "panel":
      // 吸顶灯：扁圆盘
      return new CylinderGeometry(r, r, height, 24);
    case "ring":
      // 筒灯：平贴天花的细环（torus 默认立在 XZ 平面里像只轮子，要放平）
    {
      const ring = new TorusGeometry(Math.max(0.02, r - height / 2), height / 2, 8, 20);
      ring.rotateX(Math.PI / 2);
      return ring;
    }
    case "strip":
      // 灯带：长条
      return new BoxGeometry(size.width, height, Math.max(0.02, size.depth));
    case "spot":
      // 射灯：小锥（圆柱近似，斜切面用旋转表现）
      return new CylinderGeometry(r * 0.5, r, height, 12);
    case "cone":
      // 台灯/落地灯罩：上窄下宽
      return new CylinderGeometry(r * 0.6, r, height, 16, 1, true);
    case "sphere": {
      // 吊灯球：竖向按 height 拉伸
      const sphere = new SphereGeometry(r, 16, 12);
      sphere.scale(1, height / (r * 2), 1);
      return sphere;
    }
    case "bulb":
    default: {
      const bulb = new SphereGeometry(r * 0.7, 12, 10);
      bulb.scale(1, height / (r * 1.4), 1);
      return bulb;
    }
  }
}

/**
 * 发光材质：灯亮时用 emissive 自发光。
 *
 * 不用 MeshBasicMaterial：basic 不吃光照，与场景其余部分格格不入，
 * 看起来像贴了张亮色贴纸。standard + 高 emissive 才是"灯在发光"的观感。
 */
export function emissiveMaterial(hex: string, intensity: number): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: hex,
    emissive: hex,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0
  });
}
