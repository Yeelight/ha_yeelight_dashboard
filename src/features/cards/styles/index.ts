import type { CSSResultGroup } from "lit";

import { dashboardCardBaseStyles } from "../../../shared/styles/base";
import { dashboardCardContentStyles } from "./content";
import { dashboardCardControlStyles } from "./controls";
import { dashboardCardComfortStyles } from "./comfort";
import { dashboardCardOperationsStyles } from "./operations";
import { dashboardCardProductStyles } from "./product";
import { dashboardCardAccentStyles } from "./accents";
import { dashboardCardUtilityStyles } from "./utility";

export const dashboardCardStyles: CSSResultGroup = [
  dashboardCardBaseStyles,
  dashboardCardContentStyles,
  dashboardCardComfortStyles,
  dashboardCardOperationsStyles,
  dashboardCardUtilityStyles,
  dashboardCardProductStyles,
  dashboardCardAccentStyles,
  dashboardCardControlStyles
];
