import { EN_EDITOR } from "./locales/en/editor";
import { EN_LABEL } from "./locales/en/label";
import { EN_CARD } from "./locales/en/card";
import { EN_STATE } from "./locales/en/state";
import { EN_METRIC } from "./locales/en/metric";
import { EN_RECIPE } from "./locales/en/recipe";
import { EN_ONBOARDING } from "./locales/en/onboarding";
import { EN_EMPTY } from "./locales/en/empty";
import { EN_FLOORPLAN } from "./locales/en/floorplan";
import { EN_FLOORPLAN_EDITOR } from "./locales/en/floorplan-editor";
import { EN_SECTION } from "./locales/en/section";
import { EN_CANVAS } from "./locales/en/canvas";
import { EN_SETUP } from "./locales/en/setup";
import { EN_VIEW } from "./locales/en/view";
import { EN_ACTION } from "./locales/en/action";
import { EN_ERROR } from "./locales/en/error";
import { EN_CONTROL } from "./locales/en/control";
import { EN_WIDGET } from "./locales/en/widget";

// 翻译表按命名空间拆分到 locales/<语言>/<命名空间>.ts，本文件只做汇总。
// 新增文案时改对应命名空间的文件，避免单文件持续膨胀。
export const EN = {
  ...EN_EDITOR,
  ...EN_LABEL,
  ...EN_CARD,
  ...EN_STATE,
  ...EN_METRIC,
  ...EN_RECIPE,
  ...EN_ONBOARDING,
  ...EN_EMPTY,
  ...EN_FLOORPLAN,
  ...EN_FLOORPLAN_EDITOR,
  ...EN_SECTION,
  ...EN_CANVAS,
  ...EN_SETUP,
  ...EN_VIEW,
  ...EN_ACTION,
  ...EN_ERROR,
  ...EN_CONTROL,
  ...EN_WIDGET,
} as const;
