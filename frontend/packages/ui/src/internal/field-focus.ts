// 1px 原有边框与同色的 1px 外圈相接，聚焦时不改变布局。
export const fieldFocus = [
  "focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:transition-none",
  "aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive",
];

// 只响应输入区，附加按钮保留自己的键盘焦点。
export const groupFocus = [
  "has-[[data-slot=input]:focus-visible]:border-ring has-[[data-slot=input]:focus-visible]:ring-1 has-[[data-slot=input]:focus-visible]:ring-ring has-[[data-slot=input]:focus-visible]:transition-none",
  "has-[[data-slot=input][aria-invalid=true]]:border-destructive has-[[data-slot=input][aria-invalid=true]:focus-visible]:ring-destructive",
];
