import { defineConfig } from "vite";

/**
 * 产物拆分：按「模块边界」切 chunk，落盘到 chunks/<模块>/ 目录。
 *
 * 两个入口：
 * - `ha_yeelight_dashboard`       仪表盘（策略 + 视图 + 卡片），首屏加载；
 * - `ha_yeelight_floorplan_editor` 户型编辑器面板，仅 panel_custom 的
 *   module_url 打开时才加载，仪表盘首屏不为它付代价。
 *
 * chunk 分组按 src 的模块结构一一对应，目的有三：
 * 1. 排查问题时能直接看出「这段代码属于哪个模块」，产物文件名与源码目录同构；
 * 2. 依赖方向被 chunk 边界固化，误引入跨层依赖会立刻体现在文件关系上；
 * 3. 增量更新时浏览器只需重新下载变化的那几个模块文件。
 *
 * 分组顺序有两条硬约束：
 * 1. 底座（vendor/shared/domain）必须排前面，否则 domain/floorplan 的纯函数会被
 *    floorplan 组收走，编辑器就跟着首屏一起下载；
 * 2. 子目录组（floorplan/editor）必须排在父组（floorplan）之前，否则会被父组吃掉。
 */
export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // 产物随镜像落到板上 /config/www/，是排障时唯一能直接读的那份代码。
    // 关掉压缩换来可读的变量名与保留的注释，实测体积 +36%，传输体积交给
    // HTTP 层 Content-Encoding 处理，这个代价换排障效率值得。
    minify: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        "ha_yeelight_dashboard": "src/index.ts",
        "ha_yeelight_floorplan_editor": "src/panel.ts"
      },
      output: {
        format: "es",
        entryFileNames: "[name].js",
        // 必须带内容 hash：/local 的 Cache-Control 是 31 天，chunk 名字固定会让升级后的新代码被旧缓存顶掉
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "chunks/[name][extname]",
        codeSplitting: {
          groups: [
            // three.js 必须单独成块：1.3MB 绝不能落在首屏。
            // 它由 scene-3d 动态 import，只有用户切到 3D 视图才会下载；
            // 但若并入 vendor，vendor 会同时被 lit 静态引用，
            // three 就跟着首屏一起下来了（实测首屏 1.3MB）。
            { name: "three", test: /[\\/]node_modules[\\/]three[\\/]/ },
            { name: "vendor", test: /[\\/]node_modules[\\/]/ },
            { name: "shared", test: /[\\/]src[\\/]shared[\\/]/ },
            { name: "domain", test: /[\\/]src[\\/]domain[\\/]/ },
            // scene-3d 必须独立成块，且排在 floorplan 之前。
            // 它被 geometry-card 动态 import；若并进 floorplan 组，
            // 动态 import 会被静态化，three 就跟着首屏一起下来了。
            { name: "floorplan/scene3d", test: /[\\/]src[\\/]features[\\/]floorplan[\\/]components[\\/]scene-3d[\\/.]/ },
            { name: "floorplan/editor", test: /[\\/]src[\\/]features[\\/]floorplan[\\/]editor[\\/]/ },
            // cards 子目录排在 cards 之前：卡片编辑器只有配置弹窗才用到，
            // 样式是纯 CSS 结果，板子层是各内容板的渲染，三者职责不重叠。
            { name: "cards/editor", test: /[\\/]src[\\/]features[\\/]cards[\\/]editor[\\/]/ },
            // dashboard 选项编辑单独成块：HA 只加载入口一个模块，策略编辑器元素
            // 必须在入口就 define，所以这块无法从首屏剥离；拆开是为了让「策略本体」
            // 与「配置表单」的文件边界在产物里也看得见。
            { name: "dashboard/options", test: /[\\/]src[\\/]features[\\/]dashboard[\\/]options[\\/]/ },
            { name: "cards/styles", test: /[\\/]src[\\/]features[\\/]cards[\\/]styles[\\/]/ },
            { name: "cards/boards", test: /[\\/]src[\\/]features[\\/]cards[\\/]boards[\\/]/ },
            { name: "floorplan", test: /[\\/]src[\\/]features[\\/]floorplan[\\/]/ },
            { name: "recipes", test: /[\\/]src[\\/]recipes[\\/]/ },
            { name: "onboarding", test: /[\\/]src[\\/]features[\\/]onboarding[\\/]/ },
            { name: "cards", test: /[\\/]src[\\/]features[\\/]cards[\\/]/ },
            { name: "dashboard", test: /[\\/]src[\\/]features[\\/]dashboard[\\/]/ }
          ]
        }
      }
    }
  }
});
