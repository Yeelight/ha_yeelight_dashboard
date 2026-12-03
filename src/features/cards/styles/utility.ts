import type { CSSResultGroup } from "lit";

import { dashboardCardImageStyles } from "./image-content";
import { dashboardCardNoteStyles } from "./note-content";
import { dashboardCardPanelActionStyles } from "./panel-actions";

/**
 * 通用内容板样式（面板操作 / 图片 / 笔记）。
 *
 * 三类内容原本挤在同一个文件里，各占上百行且互不相关；
 * 现在按内容类型分文件，新增一种内容板只动自己那份。
 */
export const dashboardCardUtilityStyles: CSSResultGroup = [
  dashboardCardPanelActionStyles,
  dashboardCardImageStyles,
  dashboardCardNoteStyles
];
