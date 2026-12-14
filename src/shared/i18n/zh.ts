import { ZH_EDITOR } from "./locales/zh/editor";
import { ZH_LABEL } from "./locales/zh/label";
import { ZH_CARD } from "./locales/zh/card";
import { ZH_STATE } from "./locales/zh/state";
import { ZH_METRIC } from "./locales/zh/metric";
import { ZH_RECIPE } from "./locales/zh/recipe";
import { ZH_ONBOARDING } from "./locales/zh/onboarding";
import { ZH_EMPTY } from "./locales/zh/empty";
import { ZH_FLOORPLAN } from "./locales/zh/floorplan";
import { ZH_FLOORPLAN_EDITOR } from "./locales/zh/floorplan-editor";
import { ZH_SECTION } from "./locales/zh/section";
import { ZH_CANVAS } from "./locales/zh/canvas";
import { ZH_SETUP } from "./locales/zh/setup";
import { ZH_VIEW } from "./locales/zh/view";
import { ZH_ACTION } from "./locales/zh/action";
import { ZH_ERROR } from "./locales/zh/error";
import { ZH_CONTROL } from "./locales/zh/control";
import { ZH_WIDGET } from "./locales/zh/widget";

// 翻译表按命名空间拆分到 locales/<语言>/<命名空间>.ts，本文件只做汇总。
// 新增文案时改对应命名空间的文件，避免单文件持续膨胀。
export const ZH = {
  ...ZH_EDITOR,
  ...ZH_LABEL,
  ...ZH_CARD,
  ...ZH_STATE,
  ...ZH_METRIC,
  ...ZH_RECIPE,
  ...ZH_ONBOARDING,
  ...ZH_EMPTY,
  ...ZH_FLOORPLAN,
  ...ZH_FLOORPLAN_EDITOR,
  ...ZH_SECTION,
  ...ZH_CANVAS,
  ...ZH_SETUP,
  ...ZH_VIEW,
  ...ZH_ACTION,
  ...ZH_ERROR,
  ...ZH_CONTROL,
  ...ZH_WIDGET,
} as const;
