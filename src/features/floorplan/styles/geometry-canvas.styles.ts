import { css } from "lit";

/**
 * 户型图卡的画布容器与 2D 图层：地面、墙线、门洞与门扇、双线窗、家具、房间标签、点击热区。
 * 所有长度都带 px —— SVG 用户单位下无单位的 CSS 长度会被整条声明丢弃。
 */
export const floorplanCanvasStyles = css`
    /* ---------- 画布 ---------- */
    /* 挂件层的挂载点：自己不占盒子，里面的挂件层才是栅格子项 */
    .fp-board {
      display: contents;
    }

    .fp-viewport {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 0;
      border-radius: 14px;
      background:
        radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--yd-accent) 4%, transparent), transparent 62%),
        var(--fp-canvas);
      border: 1px solid var(--yd-border);
      overflow: hidden;
    }

    /* 3D 换成更深的空间底：体块只有压在一层暗底上才立得起来。
       3D 没有 SVG 撑高度，舞台高度完全由宽高比决定（canvas 绝对定位铺满，见 .fp-canvas3d）。
       宽屏 16:10；窄屏 4:5——竖屏手机上一张横着的户型需要更高的舞台才装得下地面标签。 */
    .fp-viewport.is-3d {
      /* 卡片填满一屏时听栅格行的（视角控件展开、页脚都要占高度）；卡片按内容定高时才看宽高比。
         不写这句，带宽高比的栅格项会按宽度反算高度，盖过页脚并伸出卡片。 */
      align-self: stretch;
      /* 宽度必须写死成占满：只靠 stretch，浏览器会拿被拉伸出来的高度按宽高比反算宽度，
         矮而宽的卡里画布只占左边一块、右边空出一截。两轴都定下来，宽高比就只在按内容定高时起作用。 */
      width: 100%;
      aspect-ratio: 16 / 10;
      background:
        radial-gradient(120% 90% at 50% 10%, color-mix(in srgb, var(--yd-surface) 26%, transparent), transparent 65%),
        var(--fp-stage);
    }

    /* 不要给 .fp-viewport 加 min-height：手机上浏览器会把"最小高度"按宽高比反算成最小宽度
       （320px × 16 / 9 ≈ 569px），整张卡被撑出屏幕。高度只交给宽高比。 */
    @container (max-width: 560px) {
      .fp-viewport.is-3d {
        aspect-ratio: 4 / 5;
      }
    }

    /* three.js 画布：铺满视口，接收拖拽旋转。
       绝对定位是必须的：canvas 的 width/height 属性会被 three.js 改写成绘制缓冲尺寸，
       留在文档流里就成了视口的"最小内容宽度"，手机上同样会把卡撑出屏幕。 */
    .fp-canvas3d {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      cursor: grab;
      touch-action: none;
      outline: none;
    }

    .fp-canvas3d:active {
      cursor: grabbing;
    }

    /* 悬停在一台可点的设备上：光标变手型，提示"这里能点"。按下做手势时这个 class 会先摘掉，仍是抓手 */
    .fp-canvas3d.is-hovering {
      cursor: pointer;
    }

    /* 2D 舞台：缩放/平移手势都落在这里，svg 只是它的内容。
       舞台拉伸填满视口，svg 再 100%/100% 跟随：卡片封顶后视口高度是确定的，
       图纸按 meet 缩进舞台；视口高度不确定时舞台高度 = svg 的固有高度。 */
    .fp-stage {
      position: relative;
      display: flex;
      flex: 1 1 auto;
      align-self: stretch;
      min-width: 0;
      min-height: 0;
      touch-action: none;
      cursor: grab;
      outline: none;
    }

    .fp-stage:active {
      cursor: grabbing;
    }

    .fp-stage:focus-visible {
      border-radius: 10px;
      box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--fp-accent) 55%, transparent);
    }

    .fp-svg {
      display: block;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      overflow: visible;
      transition: opacity 0.2s ease;
    }

    /* 载入中：没有 svg 也没有 canvas 撑高度，用与 3D 舞台同比例的占位，避免加载完跳一下 */
    .fp-viewport.is-loading {
      aspect-ratio: 16 / 10;
    }

    @container (max-width: 560px) {
      .fp-viewport.is-loading {
        aspect-ratio: 4 / 5;
      }
    }

    .fp-viewport.is-loading .fp-empty {
      width: 100%;
      height: 100%;
      border: 0;
      background: transparent;
    }

    /* 窄卡按内容高度：图纸的宽高比在手机上只占中间一条，给舞台一个最小高度
       留出手势空间，双指放大后有地方可拖。 */
    @container (max-width: 759px) {
      .fp-stage {
        min-height: min(56vh, 520px);
      }
    }

    .fp-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 11.5px;
      color: var(--secondary-text-color, #727272);
      min-width: 0;
    }

    .fp-foot span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-empty {
      display: grid;
      place-items: center;
      gap: 6px;
      padding: 28px 16px;
      text-align: center;
      font-size: 13px;
      color: var(--secondary-text-color, #727272);
      border-radius: 14px;
      border: 1px dashed color-mix(in srgb, var(--yd-border) 90%, transparent);
      background: color-mix(in srgb, var(--yd-surface-muted) 40%, transparent);
    }

    /* ============================================================
       2D 户型
       ============================================================ */
    /* --fx-floor 是房间自己的地板色（plan-2d.ts 挂变量，plan-appearance.ts 派生），没自定义时走主题地面色 */
    .fp-room {
      fill: var(--fx-floor, var(--fp-room, #ffffff));
      stroke: none;
      transition: fill 0.25s ease;
    }

    /* 地面材质的图案层（木纹 / 方格 / 点阵，见 plan-2d-patterns.ts）：只负责质感，不参与点击 */
    .fp-room-pattern {
      pointer-events: none;
    }

    /* 亮灯不改房间填充：改了就与门窗洞口的颜色对不上（洞口用的是 --fp-room），
       墙被挖开的地方会比地面更白，看着像贴了张白纸。
       亮灯完全由房间中心的光晕 + 灯数文字表达，地面保持中性，
       观感也更稳——白天不开灯与开了灯的房间，墙线和家具的对比度一致。 */

    /* 房间地面不挂 filter: drop-shadow。
       那层 4.5% 的下投影肉眼几乎看不出，却让每个房间多走一遍滤镜合成。
       （12-07 的旧构建在真实 Edge 里点房间会整片画黑，当时以为是这层滤镜，
       逐项二分后证明不是；去掉它只是少一个合成层，画布压深后地面的层次由明度差撑住。） */

    /* 户外区域：石材/防腐木的冷灰底 + 虚线轮廓。
       色相往绿灰偏一点而不是纯灰，否则和"没填充的空白"分不开。 */
    .fp-railing {
      stroke: color-mix(in srgb, var(--fp-wall-solid) 85%, #5b6470);
      stroke-width: var(--fp-w-mid);
      stroke-linecap: square;
    }

    .fp-room.outdoor {
      fill: color-mix(in srgb, var(--fp-canvas) 78%, #8fa58a);
      stroke: color-mix(in srgb, var(--fp-wall-solid) 70%, transparent);
      stroke-width: var(--fp-w-thin);
      stroke-dasharray: calc(var(--fp-w-thin) * 3) calc(var(--fp-w-thin) * 2.5);
    }

    .fp-room-wash {
      pointer-events: none;
      fill: var(--fp-lit, #f6a400);
      opacity: 0;
      transition: opacity 0.3s ease;
    }

    .fp-room-wash.lit {
      opacity: 0.05;
    }

    /* fill 由渲染层用 attribute 动态指定渐变 id（同页多卡不能共用固定 id），
       这里绝不能声明 fill，否则 CSS 压过 attribute 会把光晕画成实心块。 */
    /* 房间中心的柔光团：fill 由渲染层按实例 id 指定，此处不声明 fill。 */
    .fp-room-glow,
    .fp-room-pool {
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.35s ease;
    }

    .fp-room-glow.lit,
    .fp-room-pool.lit {
      opacity: 1;
    }

    /* 墙按真实厚度画成矩形带（不是双层描边）。
       描边在转角处会留缺口、相邻墙交叠还会叠色；矩形填充转角是实心的。 */
    .fp-walls {
      fill: var(--fp-wall-solid, #b9bcc2);
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 22%, var(--fp-wall-solid, #b9bcc2));
      pointer-events: none;
    }

    /* 细描边给出墙的截面边缘。没有它，浅色墙在浅色地面上就是模糊一片；
       有了它，墙的厚度与走向才读得出来。
       --fx-wall 是所属房间的自定义墙面色（没设时 inherit 组里的主题墙色）。 */
    .fp-wall {
      fill: var(--fx-wall, inherit);
      stroke-linejoin: round;
      stroke-width: var(--fp-w-edge, 0.006);
    }

    /* 门洞/窗洞是把墙体抹掉，抹掉的区域露出的是两侧的地面。
       这里只是默认色（主题地面色）：有自定义地板时，渲染把抹墙线拆成两半、
       各自内联成所在房间的地面色，墙外那一半内联成画布底色（见 plan-2d-common 的 renderOpeningGap）。 */
    .fp-door-gap,
    .fp-window-gap {
      stroke: var(--fx-gap, var(--fp-room));
      stroke-linecap: butt;
    }

    /* --fx-part：门扇 / 窗框的外观（自定义色直接用，木色 / 烤漆掺墙面色），没设时走主题默认 */
    .fp-door-leaf {
      stroke: var(--fx-part, var(--fp-line));
      stroke-linecap: round;
    }

    .fp-door-arc {
      fill: none;
      stroke: var(--fp-line, rgba(90, 96, 104, 0.6));
      opacity: 0.75;
    }

    /* 窗不用饱和蓝——那是 UI 强调色，画在平面图上像贴了胶带。
       改成与墙同色系的细线，靠"墙体被挖开"的留白表达窗。 */
    .fp-window {
      stroke: var(--fx-part, color-mix(in srgb, var(--fp-wall) 58%, var(--fp-room)));
      stroke-linecap: butt;
    }

    /* 窗台高在平面图上的线型：高窗（剖切面之上）虚线，落地窗加粗。
       线宽与虚线间距写在 plan-2d 的内联样式里（随画布宽度换算），这里只管语义上不变的部分；
       class 挂在窗那一组（.fp-window-g）上，组里的框线、扇线一起变。 */
    .fp-window-g.is-high .fp-window {
      opacity: 0.85;
    }

    .fp-window-g.is-floor .fp-window {
      stroke: var(--fx-part, color-mix(in srgb, var(--fp-wall) 78%, var(--fp-room)));
    }

    /* 有实时开合数据时窗扇 / 平开弧跟随比例，颜色沿用窗框色 */
    .fp-window-leaf {
      stroke: var(--fx-part, color-mix(in srgb, var(--fp-wall) 58%, var(--fp-room)));
    }

    .fp-window-arc {
      fill: none;
      stroke: var(--fp-line, rgba(90, 96, 104, 0.6));
      opacity: 0.55;
    }

    /* 开启刻度：淡线是窗的全长，强调色实线是已推开的部分 */
    .fp-window-scale {
      stroke: color-mix(in srgb, var(--fp-line) 38%, transparent);
      pointer-events: none;
    }

    .fp-window-open {
      stroke: var(--fp-accent, var(--fp-lit, #f6a400));
      pointer-events: none;
    }

    /* 帘轨类的实时开合：对开的两片帘布盖在符号上按比例收向两端，下方一条开合比例条 */
    .fp-cloth-panel {
      fill: color-mix(in srgb, var(--fp-soft, #9aa3ae) 46%, var(--fp-fill, #d9d4cc));
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 72%, transparent);
      pointer-events: none;
    }

    .fp-cloth-track {
      stroke: color-mix(in srgb, var(--fp-line) 38%, transparent);
      pointer-events: none;
    }

    .fp-cloth-fill {
      stroke: var(--fp-accent, var(--fp-lit, #f6a400));
      pointer-events: none;
    }

    /* 屏幕类开着：屏幕铺一层暖亮色（与 3D 的自发光屏幕同一语义） */
    .fp-screen-glow {
      fill: color-mix(in srgb, var(--fp-lit, #f6a400) 42%, #e8f3ff);
      stroke: color-mix(in srgb, var(--fp-lit, #f6a400) 60%, transparent);
      opacity: 0.9;
      pointer-events: none;
    }

    /* 家具：浅白面 + 明确描边。混进强调色会发蓝，和暖色地面打架。 */
    .fp-furniture {
      fill: var(--fp-fill, #e3e6ea);
      stroke: color-mix(in srgb, var(--fp-line, rgba(90, 96, 104, 0.6)) 34%, transparent);
      rx: 0.05px;
    }

    /* 填充分档以目录 finish 为准（fp-finish-*），与 3D 的材质档一一对应 */

    /* 木器：偏暖的浅棕，与 3D 的木纹材质呼应 */
    .fp-finish-wood .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wood, #c8a97e) 42%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 34%, transparent);
    }
    .fp-finish-wood .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 62%, transparent);
    }

    /* 深木：柜架类压一档，和桌面木器拉开层次 */
    .fp-finish-dark .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 52%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 60%, transparent);
    }
    .fp-finish-dark .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 78%, transparent);
    }

    /* 布艺：偏冷的浅灰，与 3D 的 softMaterial 同族 */
    .fp-finish-soft .fp-furniture {
      fill: color-mix(in srgb, var(--fp-soft, #9aa3ae) 28%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 46%, transparent);
    }
    .fp-finish-soft .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-line, #555) 44%, transparent);
    }

    /* 家电：冷白壳 + 更硬的边，一眼和木器分开 */
    .fp-finish-appliance .fp-furniture {
      fill: color-mix(in srgb, var(--fp-soft, #9aa3ae) 14%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 50%, transparent);
    }
    .fp-finish-appliance .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-line, #555) 48%, transparent);
    }

    /* 绿植：叶绿低饱和 */
    .fp-finish-leaf .fp-furniture {
      fill: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 32%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 56%, transparent);
    }
    .fp-finish-leaf .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 78%, transparent);
    }

    /* 建筑结构（楼梯/栏杆/柱）：中性、与墙同族，不属于"家具色" */
    .fp-finish-structure .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 22%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 46%, transparent);
    }
    .fp-finish-structure .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 66%, transparent);
    }

    /* 铺层（地毯、地垫、草皮、木平台）：面是淡淡的一层，细线用中性的灰，和面拉开对比 */
    .fp-finish-rug .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-line) 50%, transparent);
    }
    .fp-finish-rug .fp-furniture-dot {
      fill: color-mix(in srgb, var(--fp-line) 42%, transparent);
    }

    /* 自定义了主体色的家具（has-style）：盖过上面的材质分档。
       面用锚色掺一点主题面色，线用锚色掺主题墨色后的版本（--fx-line，见 plan-appearance.ts），
       深色主题下描边比面亮、浅色主题下比面深。var() 的兜底只在变量缺失时兜底。 */
    .has-style .fp-furniture {
      fill: color-mix(in srgb, var(--fx-body) 78%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fx-line, var(--fp-line)) 72%, transparent);
    }
    .has-style .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fx-line, var(--fp-line)) 70%, transparent);
    }
    .has-style .fp-furniture-part {
      stroke: var(--fx-line, var(--fp-line));
      stroke-opacity: 0.7;
    }
    .has-style .fp-furniture-dot {
      fill: var(--fx-line, var(--fp-line));
    }
    /* 铺层（地毯等）的主体是它自己那一面色 */
    .has-style .fp-rug {
      fill: color-mix(in srgb, var(--fx-body) 55%, var(--fp-room));
      stroke: color-mix(in srgb, var(--fx-line, var(--fp-line)) 70%, transparent);
    }
    /* 灯罩 = 主体槽（与 3D 的 rawShade 取 body.color 一致）。亮灯时让位给灯光色：.is-lit 规则在后面 */
    .has-style .fp-light-fixture {
      fill: color-mix(in srgb, var(--fx-body) 78%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fx-line, var(--fp-line)) 72%, transparent);
    }

    /* 其余槽位的自定义颜色 → 符号上对应的笔画（每个槽位一个 class，见 plan-2d-common.ts）：
       soft = 坐垫 / 床垫 / 枕头等软装面，glass = 屏面 / 灶头 / 舱门，accent = 深色零件面与点，
       leaf = 叶冠描边，water = 水面。没设颜色的槽位保持中性画法。 */
    .has-soft .fp-part-soft {
      fill: color-mix(in srgb, var(--fx-soft) 78%, var(--fp-fill));
    }
    .has-glass .fp-part-glass {
      fill: color-mix(in srgb, var(--fx-glass) 78%, var(--fp-fill));
    }
    .has-accent .fp-part-dark {
      fill: color-mix(in srgb, var(--fx-accent, #1976d2) 58%, var(--fp-fill, #e3e6ea));
    }
    .has-accent .fp-furniture-dot {
      fill: var(--fx-accent, #1976d2);
    }
    .has-leaf .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fx-leaf, var(--fp-line)) 78%, transparent);
    }
    .has-water .fp-water {
      fill: color-mix(in srgb, var(--fx-water) 78%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fx-water) 72%, transparent);
    }

    /* 吊装标记：灯具装在剖切面之上时符号外的一圈虚线（线宽与虚线节奏由 svg 根上的内联样式给）。
       线色与家具内部符号线同档，只作示意 */
    .fp-mount-ring {
      fill: none;
      stroke: color-mix(in srgb, var(--fp-line) 55%, transparent);
      pointer-events: none;
    }
    .has-style .fp-mount-ring {
      stroke: color-mix(in srgb, var(--fx-line, var(--fp-line)) 72%, transparent);
    }

    /* 水面：泳池/鱼缸 */
    .fp-water {
      fill: color-mix(in srgb, var(--fp-water, #4f9fd6) 38%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-water, #4f9fd6) 56%, transparent);
    }

    .fp-furniture-dot {
      fill: color-mix(in srgb, var(--fp-line) 55%, transparent);
    }

    /* 家具内部结构线（枕头、扶手、分格）：比轮廓更淡，只是"暗示"。 */
    .fp-furniture-line {
      fill: none;
      stroke: color-mix(in srgb, var(--fp-line) 26%, transparent);
      stroke-linecap: round;
      stroke-width: var(--fp-w-hair, 0.008);
    }

    /* 字号由 plan-2d 内联给出（按画布实际宽度换算），这里的值只在脚本失效时兜底 */
    .fp-room-name {
      fill: var(--primary-text-color, #212121);
      font-size: 16px;
      font-weight: 650;
      text-anchor: middle;
      pointer-events: none;
      letter-spacing: 0.01em;
    }

    .fp-room-count {
      fill: var(--secondary-text-color, #727272);
      font-size: 13px;
      font-weight: 600;
      text-anchor: middle;
      pointer-events: none;
      font-variant-numeric: tabular-nums;
    }

    .fp-room-count.lit {
      fill: color-mix(in srgb, var(--fp-lit) 88%, var(--primary-text-color, #212121));
    }

    /* 米制网格：给平面图一个"图纸"的底子。
       细网格几乎不可见、每 5 格加粗一档，退后到地面之下但存在于景深里。 */
    .fp-grid-line {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 9%, transparent);
      stroke-linecap: butt;
    }

    .fp-grid-line.major {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 16%, transparent);
    }

    /* 房间地面上的网格：只留很淡的一层，够看出格距、不干扰家具与文字。 */
    .fp-grid-on-floor {
      opacity: 0.5;
    }

    /* 尺寸标注：建筑图纸的惯例是比房间名更淡、比网格更实，
       它是参考信息，不该抢房间名的注意力。 */
    .fp-dimensions line {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 26%, transparent);
      stroke-linecap: butt;
    }

    .fp-dim-text {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 55%, var(--secondary-text-color, #727272));
      text-anchor: middle;
      dominant-baseline: middle;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
    }

    /* 面积是房名之下的第二层信息：比灯数沉、比房名淡。 */
    .fp-room-area {
      fill: var(--secondary-text-color, #727272);
      text-anchor: middle;
      pointer-events: none;
      font-variant-numeric: tabular-nums;
      opacity: 0.82;
    }

    /* 浏览器自带的焦点环必须关掉。平面图的 viewBox 以米为单位，Chromium 会把这圈 5px 的
       auto 焦点环按用户单位描在热区多边形上——画出来是盖住半张图的实心黑盘外加一圈白边
       （12-07 用户报的「点房间一圈黑」，真实 Edge 里能稳定复现）。
       键盘焦点改由下面自己的虚线描边表达。 */
    .fp-hit {
      fill: transparent;
      cursor: pointer;
      outline: none;
    }

    .fp-hit:hover {
      fill: color-mix(in srgb, var(--fp-accent) 9%, transparent);
    }

    .fp-hit:focus-visible {
      fill: color-mix(in srgb, var(--fp-accent) 12%, transparent);
      stroke: var(--fp-accent, #1976d2);
      stroke-width: var(--fp-w-thin, 0.012);
      stroke-dasharray: var(--fp-dash, 0.04 0.03);
      stroke-linejoin: round;
    }

    /* 被选中的房间（设备清单浮层正指着它）：一圈实线勾出轮廓，比悬停的淡填充明确得多。
       选中线画在墙的内侧：stroke 沿多边形边线居中，外扩的半根会被上面的墙体盖住。 */
    .fp-hit.is-selected {
      fill: color-mix(in srgb, var(--fp-accent, #1976d2) 10%, transparent);
      stroke: var(--fp-accent, #1976d2);
      stroke-width: var(--fp-w-mid);
      stroke-linejoin: round;
    }

    /* 门窗热区：平时完全看不见，悬停/键盘聚焦时沿洞口亮一条粗线 */
    .fp-opening {
      cursor: pointer;
      outline: none;
    }

    /* 线段没有内部可言：只有描边本身可点，透明也算"画了" */
    .fp-opening-hit {
      stroke: transparent;
      pointer-events: stroke;
    }

    .fp-opening-halo {
      stroke: transparent;
      pointer-events: none;
      transition: stroke 0.15s ease;
    }

    .fp-opening:hover .fp-opening-halo,
    .fp-opening:focus-visible .fp-opening-halo {
      stroke: color-mix(in srgb, var(--fp-accent) 38%, transparent);
    }

    .fp-opening:focus-visible .fp-opening-halo {
      stroke-dasharray: var(--fp-dash, 0.04 0.03);
    }

    /* ---------- 绑定实体的状态标记 ---------- */
    /* 贴在设备旁的小徽标：能控制的实体显示开/关点，传感器显示读数胶囊，失联显示红色感叹号。
       灯具不显示——它的开关状态已经由整盏灯变亮表达。 */
    .fp-marks {
      pointer-events: none;
    }

    /* 3D 状态徽标：HTML 盖在画布上，样子与上面的 SVG 徽标一致 */
    .fp-3d-marks {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      border-radius: inherit;
    }

    .fp-mark3d {
      position: absolute;
      left: 0;
      top: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      opacity: 0;
      pointer-events: none;
      white-space: nowrap;
      will-change: transform;
    }

    .fp-mark3d.is-on,
    .fp-mark3d.is-off {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      border: 1.5px solid var(--fp-line);
    }

    .fp-mark3d.is-on {
      border-color: var(--fp-accent);
      background: var(--fp-accent);
      box-shadow: 0 0 0 3px var(--fp-lit-soft);
    }

    .fp-mark3d.is-off {
      border-color: color-mix(in srgb, var(--fp-line) 72%, transparent);
      background: var(--fp-room);
    }

    .fp-mark3d.is-scene {
      width: 17px;
      height: 17px;
      border-radius: 50%;
      border: 1.5px solid var(--fp-accent);
      background: color-mix(in srgb, var(--fp-room) 80%, transparent);
    }

    .fp-mark3d.is-scene::before {
      content: "▶";
      margin-left: 1px;
      color: var(--fp-accent);
      font-size: 8px;
      line-height: 1;
    }

    .fp-mark3d.is-value {
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--fp-line) 48%, transparent);
      background: color-mix(in srgb, var(--fp-room) 92%, transparent);
      color: var(--primary-text-color, #212121);
      font-size: 10.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }

    .fp-mark3d.is-missing {
      width: 17px;
      height: 17px;
      border-radius: 50%;
      border: 1.5px solid var(--fp-room);
      background: var(--error-color, #db4437);
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
    }

    /* 悬停的徽标：亮一圈、放大一点，和模型上的高亮框一起指明"点的是哪一件" */
    .fp-mark3d.is-hover {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--fp-accent) 34%, transparent);
      scale: 1.2;
    }

    /* 被选中的设备（设备浮层正指着它）：立体里一圈强调色环，和平面里的选中环是同一个语义 */
    .fp-mark3d.is-selected {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--fp-accent) 28%, transparent);
    }

    /* 正常在用的灯平时没有徽标，只有被选中时出一枚空心环 */
    .fp-mark3d.is-selected:not(.is-on):not(.is-off):not(.is-scene):not(.is-value):not(.is-missing) {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 2px solid var(--fp-accent);
      background: color-mix(in srgb, var(--fp-accent) 22%, transparent);
    }

    /* 被选中的标记（设备浮层正指着它）：一圈强调色光晕，与 3D 徽标的选中环同一语义 */
    .fp-mark.is-selected {
      filter: drop-shadow(0 0 2px color-mix(in srgb, var(--fp-accent, #f6a400) 85%, transparent));
    }

    .fp-mark.is-on {
      fill: var(--fp-accent, #1976d2);
      stroke: color-mix(in srgb, var(--fp-room, #ffffff) 72%, transparent);
      stroke-width: var(--fp-w-hair, 0.008);
    }

    .fp-mark.is-off {
      fill: var(--fp-room, #ffffff);
      stroke: color-mix(in srgb, var(--fp-line) 72%, transparent);
      stroke-width: var(--fp-w-thin, 0.012);
    }

    .fp-mark.is-scene circle {
      fill: color-mix(in srgb, var(--fp-room, #ffffff) 80%, transparent);
      stroke: var(--fp-accent, #1976d2);
      stroke-width: var(--fp-w-thin, 0.012);
    }

    .fp-mark.is-scene path {
      fill: var(--fp-accent, #1976d2);
      stroke: none;
    }

    .fp-mark.is-value rect {
      fill: color-mix(in srgb, var(--fp-room) 90%, transparent);
      stroke: color-mix(in srgb, var(--fp-line) 48%, transparent);
      stroke-width: var(--fp-w-hair, 0.008);
    }

    .fp-mark.is-value text {
      fill: var(--primary-text-color, #212121);
      text-anchor: middle;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }

    .fp-mark.is-missing circle {
      fill: var(--error-color, #db4437);
      stroke: var(--fp-room, #ffffff);
      stroke-width: var(--fp-w-hair, 0.008);
    }

    .fp-mark.is-missing text {
      fill: #ffffff;
      text-anchor: middle;
      font-weight: 700;
    }
`;

/** 灯具与可点击设备：2D 里必须一眼可辨、一点就有反馈。 */
export const floorplanFixtureStyles = css`
  /* 灯具：同心圆 + 十字光芒。平面图上灯具是从上方看的，形状不重要，符号才重要 */
  .fp-light-fixture {
    fill: color-mix(in srgb, var(--fp-fill) 78%, var(--yd-surface));
    stroke: color-mix(in srgb, var(--fp-line) 62%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
  }
  .fp-light-fixture-core {
    fill: color-mix(in srgb, var(--fp-line) 34%, transparent);
    stroke: none;
  }
  .fp-light-ray {
    stroke: color-mix(in srgb, var(--fp-line) 42%, transparent);
    stroke-width: var(--fp-sym-hair, var(--fp-w-hair, 0.008));
    stroke-linecap: round;
  }

  /* 家具符号的内部零件（坐垫、枕头、盆、把手……）：面是抬升色的淡块，线是 1 个屏幕像素。
     线宽只认符号自己带的 --fp-sym-hair（plan-symbols-kit 按当前比例折成米），
     不写内联宽度，这样选中态、编辑器、磁贴都能用样式表接管。 */
  .fp-furniture-part {
    fill: color-mix(in srgb, var(--fp-surface-raised, #fff) 46%, transparent);
    stroke: color-mix(in srgb, var(--fp-line, #999) 30%, transparent);
    stroke-width: var(--fp-sym-hair, var(--fp-w-hair, 0.008));
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .fp-part-dark {
    fill: color-mix(in srgb, var(--fp-text, #333) 22%, transparent);
  }
  .fp-part-glass {
    fill: color-mix(in srgb, var(--fp-water, #4f9fd6) 24%, transparent);
  }
  .fp-furniture-line {
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: var(--fp-sym-hair, var(--fp-w-hair, 0.008));
  }
  /* 轮廓线 1.5px，细部线 1px */
  .fp-furniture.fp-furniture-edge,
  .fp-furniture-part.fp-furniture-edge,
  .fp-furniture-line.fp-furniture-edge {
    stroke-width: calc(var(--fp-sym-hair, var(--fp-w-hair, 0.008)) * 1.5);
  }
  .fp-furniture-line.fp-sym-dash {
    stroke-dasharray: calc(var(--fp-sym-hair, var(--fp-w-hair, 0.008)) * 4) calc(var(--fp-sym-hair, var(--fp-w-hair, 0.008)) * 3);
  }

  /* 点亮态：灯罩变暖、光芒线变亮，是"这盏灯开着"最直接的信号 */
  .is-lit .fp-light-fixture {
    fill: var(--fp-lit, #f6a400);
    fill-opacity: 0.82;
    stroke: color-mix(in srgb, var(--fp-lit, #f6a400) 70%, var(--fp-line));
    filter: drop-shadow(0 0 0.12px color-mix(in srgb, var(--fp-lit, #f6a400) 70%, transparent));
  }
  .is-lit .fp-light-fixture-core {
    fill: color-mix(in srgb, #ffffff 72%, var(--fp-lit, #f6a400));
  }
  .is-lit .fp-light-ray {
    stroke: color-mix(in srgb, var(--fp-lit, #f6a400) 72%, transparent);
  }

  /* 可点热区：默认完全透明，只负责接事件；hover 时给一圈淡色反馈 */
  .fp-fixture.is-clickable {
    cursor: pointer;
    outline: none;
  }
  .fp-fixture-hit {
    fill: transparent;
    stroke: none;
  }
  .fp-fixture.is-clickable:hover .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 10%, transparent);
  }
  .fp-fixture.is-clickable:focus-visible .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 16%, transparent);
    stroke: color-mix(in srgb, var(--fp-accent, #f6a400) 70%, transparent);
    stroke-width: var(--fp-w-thin, 0.012);
  }
  .fp-fixture.is-clickable:active .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 20%, transparent);
  }

  /* 被选中的设备（设备浮层正指着它）：一圈强调色环，和立体里的选中环是同一个语义 */
  .fp-fixture.is-selected .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 16%, transparent);
    stroke: color-mix(in srgb, var(--fp-accent, #f6a400) 70%, transparent);
    stroke-width: var(--fp-w-thin, 0.012);
  }
`;

/** 地毯：只表示"地上的一块区域"，绝不能像家具一样实心。 */
export const floorplanRugStyles = css`
  .fp-rug {
    fill: color-mix(in srgb, var(--fp-lit, #f6a400) 7%, var(--fp-room, #fff));
    stroke: color-mix(in srgb, var(--fp-line, #999) 26%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
    stroke-dasharray: var(--fp-dash, 0.06 0.04);
  }
`;

/**
 * 房间标签的可读性：用描边光晕而不是底衬矩形。
 *
 * paint-order: stroke 让描边画在填充下面，等于文字外圈套了一圈与地面同色的边，
 * 压在灯具符号、家具上都读得清，而且不用像矩形底衬那样估算尺寸。
 */
export const floorplanLabelPlateStyles = css`
  .fp-room-name,
  .fp-room-area,
  .fp-room-count {
    paint-order: stroke;
    stroke: var(--fp-room, #ffffff);
    stroke-width: var(--fp-label-halo, 0.03);
    stroke-linejoin: round;
  }

  /* 亮灯房间的地面被暖光染过：光晕还用原本的地面色，字周围就会浮出一圈冷灰边。
     换成掺了同比例暖色的地面色，光晕融进被照亮的地面里。 */
  .fp-room-label.lit .fp-room-name,
  .fp-room-label.lit .fp-room-area,
  .fp-room-label.lit .fp-room-count {
    stroke: color-mix(in srgb, var(--fp-lit) 19%, var(--fp-room, #ffffff));
  }
`;

/**
 * 智能设备的 2D 符号。
 * 设备本体是几厘米的小东西，在平面图上靠"符号"而不是"尺寸"辨认；
 * 颜色用强调色淡淡一层，让它与家具（中性灰）拉开，又不至于像灯具那样抢眼。
 */
export const floorplanDeviceSymbolStyles = css`
  .fp-device {
    fill: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 16%, var(--fp-room, #ffffff));
    stroke: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 55%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
  }
  .fp-device-key,
  .fp-device-screen {
    fill: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 42%, var(--fp-room, #ffffff));
  }
  .fp-device-screen {
    fill: color-mix(in srgb, var(--primary-text-color, #212121) 55%, var(--fp-room, #ffffff));
  }
  .fp-device-wave {
    fill: none;
    stroke: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 45%, transparent);
    stroke-dasharray: var(--fp-dash, 0.04 0.03);
  }
  .fp-device-dot {
    fill: color-mix(in srgb, var(--primary-text-color, #212121) 60%, transparent);
  }
  .fp-device-line {
    stroke: color-mix(in srgb, var(--primary-text-color, #212121) 55%, transparent);
  }
`;
