// Living component library (docs/PLAN_TASTE_UI.md T2): the JS-built pieces, with harmless actions.
import { actionMenu } from "./menu.js";
import { $, toast } from "./ui.js";

$("#sg-menu").replaceWith(actionMenu("Thao tác với đề", [
  { label: "Đổi tên", iconName: "pencil", onSelect: () => toast("Mẫu: đổi tên.") },
  { label: "Xóa đề", iconName: "x", danger: true, onSelect: () => toast("Mẫu: xóa đề.") },
]));
$("#sg-toast").addEventListener("click", () =>
  toast("Đã xóa bài 20261203-101600.", { undo: () => toast("Đã khôi phục."), iconName: "circle-check" }));
