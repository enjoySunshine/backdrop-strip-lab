# backdrop-strip-lab

A 4 × 3 background strip (twelve RGBA pixels) pressed three ways with the
bundled [UPNG.js](UPNG.js):

| 压法 | 文件 | 字节 | 色型 | 位深 | 调色板 | 解回 |
| --- | --- | --- | --- | --- | --- | --- |
| 不限色数（十二色全留） | [`assets/strip-original-146.png`](assets/strip-original-146.png) | **146** | 3 (indexed) | 4 | PLTE 36 B = 12 RGB，tRNS 12 B | 12/12 格一致 |
| 收成四色 | [`assets/strip-four-color-111.png`](assets/strip-four-color-111.png) | **111** | 3 (indexed) | 2 | PLTE 12 B = 4 RGB，tRNS 4 B | 与四色规格一致 |
| RGBA 原样压 | [`assets/strip-raw-rgba-119.png`](assets/strip-raw-rgba-119.png) | **119** | 6 (RGBA) | 8 | 无 | 12/12 格一致 |

字节账：146 − 111 = 35；119 − 111 = 8；146 − 119 = 27。

四色分组（5 + 4 + 2 + 1 = 12）：

- 第 1、3、8、9、11 格 → `27,81,74,240`
- 第 2、4、7、10 格 → `193,58,58,255`
- 第 5、6 格 → `35,65,20,64`（第 5 格原来是 `0,0,0,0`，压后停在半透明暗橄榄，**不回到全空**）
- 第 12 格 → `250,245,230,255`，原样未动

## 舞台

打开 [`index.html`](index.html)（直接用浏览器打开，或 `npx http-server .` 后访问）：

- 台上同时并排展示 **146 字节原色条** 与 **111 字节四色条**，均为真实 PNG 文件、
  4×3 最近邻放大，棋盘格衬出透明度；
- 每格附 RGBA 数值与 1×1 精确像素色块，四色第 5 格有「停」标记和 α=64 合成预览；
- 页面用仓库自带的 UPNG.js 解码内嵌的 PNG base64，实时报告 12/12 校验结果；
- 另含 119 字节原样压对照、字节比例条、公共十六字节文件头与块结构表。

页面不依赖任何网络资源，也没有任何会把四色第 5 格重置为 `0,0,0,0` 的操作。

## 命令

```sh
npm test                 # node --test：往返测试 + 逐字节/逐像素核对三个产物与舞台接线
node scripts/build-strip.js   # 用 UPNG 重新生成 assets/*.png 与 assets/strip-data.js（确定性输出）
```

生成脚本与测试分别在 [`scripts/build-strip.js`](scripts/build-strip.js) 和
[`test/strip-artifacts.test.js`](test/strip-artifacts.test.js)。
