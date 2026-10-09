"""notify.py —— 屏幕顶层弹框提醒（Windows，类系统通知样式）

特性
    1. 始终置顶：窗口加 HWND_TOPMOST / WS_EX_TOPMOST，并周期性重新抢占顶层，
       能压住普通应用窗口、浏览器 F11 全屏、视频播放器窗口等。
       （独占式硬件全屏的游戏画面属于另一层，任何软件窗口都压不过去）
    2. 位置可配：默认右下角（仿系统通知）；支持方位名、"x,y" 绝对坐标、"方位:偏移"。
    3. 内容可配：标题 / 正文 / 时长 / 宽度 / 明暗主题，全部有默认值。
    4. 纯标准库（tkinter + ctypes），无需安装任何第三方包。

用法
    uv run notify.py                                      # 默认内容，右下角，6 秒后消失
    uv run notify.py -m "构建完成，可以部署了" -t "CI"
    uv run notify.py -m "会议 5 分钟后开始" --position top-center --duration 8
    uv run notify.py -m "自定义位置" --position 120,200 --dark
    uv run notify.py -m "常驻提醒" --position "bottom-right:40,60" --stay
    uv run notify.py --config notify.json                 # 用配置文件作为默认值
    uv run notify.py --write-config notify.json           # 生成一份样例配置
    uv run notify.py --demo                               # 依次演示全部位置

位置写法
    方位名        top-left / top-center / top-right / left / center / right
                  bottom-left / bottom-center / bottom-right
    绝对坐标      120,200        （弹框左上角坐标，单位：像素）
    方位 + 偏移   bottom-right:40,60    （离右边 40px，离底边 60px）
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import re
import sys
import threading
import time
import tkinter as tk
import tkinter.font as tkfont
from dataclasses import dataclass, fields, replace
from pathlib import Path

# --------------------------------------------------------------------------- #
# Win32 API（进程级设置与结构体）
# --------------------------------------------------------------------------- #

USER32 = ctypes.windll.user32

HWND_TOPMOST_V = -1
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_SHOWWINDOW = 0x0040

GWL_EXSTYLE = -20
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080  # 不占用任务栏 / Alt-Tab

MONITOR_DEFAULTTONEAREST = 2

HOLE = "#ff00ff"  # 透明“挖空”色：卡片轮廓之外的区域会被当作完全透明

SLIDE_MS = 240     # 入场滑入动画时长
FADE_MS = 200      # 出场淡出动画时长

SMALL_MARGIN = 24  # 未指定偏移时，弹框离屏幕边缘的距离


class _Rect(ctypes.Structure):
    _fields_ = (("left", ctypes.c_long), ("top", ctypes.c_long),
                ("right", ctypes.c_long), ("bottom", ctypes.c_long))


class _Point(ctypes.Structure):
    _fields_ = (("x", ctypes.c_long), ("y", ctypes.c_long))


class _MonitorInfo(ctypes.Structure):
    _fields_ = (("cbSize", ctypes.c_uint), ("rcMonitor", _Rect),
                ("rcWork", _Rect), ("dwFlags", ctypes.c_uint))


def _init_api() -> None:
    """统一声明 argtypes，避免 32/64 位参数截断。"""
    USER32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p,
                                    ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, ctypes.c_uint]
    USER32.GetCursorPos.argtypes = [ctypes.POINTER(_Point)]
    USER32.GetParent.restype = ctypes.c_void_p
    USER32.MonitorFromPoint.argtypes = [ctypes.POINTER(_Point), ctypes.c_uint]
    USER32.MonitorFromPoint.restype = ctypes.c_void_p
    USER32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MonitorInfo)]
    USER32.GetMonitorInfoW.restype = ctypes.c_int
    USER32.SetForegroundWindow.argtypes = [ctypes.c_void_p]
    USER32.AllowSetForegroundWindow.argtypes = [ctypes.c_uint]


def enable_dpi_aware() -> None:
    """声明“每显示器 V2”感知：窗口坐标与尺寸都是真实像素，各显示器各自缩放时也对得上。"""
    try:
        set_ctx = USER32.SetProcessDpiAwarenessContext  # Windows 10 1703+
        set_ctx.argtypes = [ctypes.c_void_p]
        if set_ctx(ctypes.c_void_p(-4)):                 # PER_MONITOR_AWARE_V2
            return
    except Exception:
        pass
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)   # SYSTEM_DPI_AWARE 兜底
    except Exception:
        pass


def work_area(px: int, py: int) -> tuple[int, int, int, int]:
    """返回点 (px, py) 所在显示器的工作区 (left, top, width, height)，已排除任务栏。"""
    mi = _MonitorInfo()
    mi.cbSize = ctypes.sizeof(_MonitorInfo)
    hmon = USER32.MonitorFromPoint(ctypes.byref(_Point(px, py)), MONITOR_DEFAULTTONEAREST)
    if hmon and USER32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
        r = mi.rcWork
        return r.left, r.top, r.right - r.left, r.bottom - r.top
    return 0, 0, USER32.GetSystemMetrics(0), USER32.GetSystemMetrics(1)


def top_window_id(root: tk.Tk) -> int:
    """拿到 Tk 顶层窗口的真实句柄（winfo_id 给的是子窗口）。"""
    root.update_idletasks()
    child = ctypes.c_void_p(root.winfo_id())
    parent = USER32.GetParent(child)
    return int(parent) if parent else root.winfo_id()


def mark_topmost(hwnd: int, style: int = 0) -> None:
    """把窗口打上“总是最前”+“不占用任务栏”扩展样式，并立即提到顶层。"""
    if not hwnd:
        return
    try:
        get = USER32.GetWindowLongPtrW
        set_ = USER32.SetWindowLongPtrW
    except AttributeError:  # 32 位环境
        get = USER32.GetWindowLongW
        set_ = USER32.SetWindowLongW
    get.argtypes = [ctypes.c_void_p, ctypes.c_int]
    set_.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_long]
    cur = get(ctypes.c_void_p(hwnd), GWL_EXSTYLE) & 0xFFFFFFFF
    set_(ctypes.c_void_p(hwnd), GWL_EXSTYLE, (cur | style) & 0xFFFFFFFF)
    USER32.SetWindowPos(ctypes.c_void_p(hwnd), HWND_TOPMOST_V, 0, 0, 0, 0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)


def bring_front(hwnd: int) -> None:
    """尝试把弹框带到前台（抢不过用户焦点时静默失败，不影响显示）。"""
    if not hwnd:
        return
    try:
        USER32.AllowSetForegroundWindow(0xFFFFFFFF)
        USER32.SetForegroundWindow(ctypes.c_void_p(hwnd))
    except Exception:
        pass


# --------------------------------------------------------------------------- #
# 配置
# --------------------------------------------------------------------------- #

@dataclass
class Config:
    """所有可配置项，均可由命令行参数或 JSON 配置文件覆盖。"""

    title: str = "系统通知"
    message: str = "这是一条测试提醒，弹框默认出现在屏幕右下角。"
    position: str = "bottom-right"
    duration: float = 6.0      # 显示秒数；0 表示常驻，点一下或按 Esc 关闭
    width: int = 340           # 卡片宽度（像素）
    dark: bool = False         # 暗色主题
    topmost: bool = True       # 强制置顶（含周期性重抢）
    animate: bool = True       # 入场滑入 / 出场淡出动画
    sound: bool = False        # 播放提示音
    stay_top_interval: float = 0.25  # 重抢顶层的间隔（秒）


DEFAULTS = Config()

POSITIONS = {
    "top-left": ("l", "t"), "top-center": ("c", "t"), "top-right": ("r", "t"),
    "left": ("l", "c"), "center": ("c", "c"), "right": ("r", "c"),
    "bottom-left": ("l", "b"), "bottom-center": ("c", "b"), "bottom-right": ("r", "b"),
}

XY_RE = re.compile(r"^\s*(?P<x>-?\d+)\s*[,:]\s*(?P<y>-?\d+)\s*$")
POS_RE = re.compile(r"^\s*(?P<pos>[a-z-]+)\s*(?::\s*(?P<ox>\d+)\s*(?:,\s*(?P<oy>\d+))?)?\s*$")

THEMES = {
    False: dict(card="#f2f3f5", border="#e2e4e8", title="#1b1c1e",
                body="#4a4d52", accent="#0067c0", shadow="#d5d8de"),
    True: dict(card="#2b2c30", border="#3a3b40", title="#ffffff",
               body="#c7c9cd", accent="#4cc2ff", shadow="#1c1d20"),
}


def resolve_position(spec: str, w: int, h: int) -> tuple[int, int, int, int]:
    """把位置描述解析为 (目标 x, 目标 y, 入场 x, 入场 y)。"""
    hx, vy, ox, oy = None, None, SMALL_MARGIN, SMALL_MARGIN
    spec = (spec or "").strip().lower()

    m = XY_RE.match(spec)
    if m:
        x, y = int(m["x"]), int(m["y"])
        l, t, aw, ah = work_area(x, y)
        x = max(l, min(x, l + aw - w))
        y = max(t, min(y, t + ah - h))
        return x, y, x, y - h - 40

    m = POS_RE.match(spec)
    if not m or m["pos"] not in POSITIONS:
        raise SystemExit(f"未知位置 {spec!r}，可选：" + " / ".join(POSITIONS))
    hx, vy = POSITIONS[m["pos"]]
    if m["ox"]:
        ox = int(m["ox"])
    if m["oy"]:
        oy = int(m["oy"])

    cur = _Point()
    USER32.GetCursorPos(ctypes.byref(cur))
    l, t, aw, ah = work_area(cur.x, cur.y)

    x = l + aw - w - ox if hx == "r" else (l + (aw - w) // 2 if hx == "c" else l + ox)
    y = t + ah - h - oy if vy == "b" else (t + (ah - h) // 2 if vy == "c" else t + oy)

    if hx == "r":
        fx, fy = x + w + 40, y
    elif hx == "l":
        fx, fy = x - w - 40, y
    elif vy == "b":
        fx, fy = x, y + h + 40
    else:
        fx, fy = x, y - h - 40
    return x, y, fx, fy


def load_config_file(path: str | None) -> dict:
    """读 JSON 配置；找不到或格式错误时给出提示并返回空配置。"""
    path = path or os.environ.get("NOTIFY_CONFIG")
    if not path:
        return {}
    p = Path(path)
    if not p.exists():
        print(f"[notify] 配置文件不存在：{p}", file=sys.stderr)
        return {}
    try:
        # --write-config 生成的样例带 # 注释行，而 JSON 本身不支持注释，先剥掉整行注释再解析。
        text = p.read_text(encoding="utf-8-sig")
        text = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
        data = json.loads(text)
    except Exception as exc:
        print(f"[notify] 配置文件解析失败：{exc}", file=sys.stderr)
        return {}
    if not isinstance(data, dict):
        print(f"[notify] 配置文件顶层必须是 JSON 对象：{p}", file=sys.stderr)
        return {}
    known = {f.name for f in fields(Config)}
    for k in list(data):
        if k not in known:
            print(f"[notify] 忽略未知配置项 {k!r}", file=sys.stderr)
            data.pop(k)
    return data


def sample_config() -> str:
    """生成一份带注释的样例配置。"""
    body = {
        "title": DEFAULTS.title,
        "message": DEFAULTS.message,
        "position": DEFAULTS.position,
        "duration": DEFAULTS.duration,
        "width": DEFAULTS.width,
        "dark": DEFAULTS.dark,
        "topmost": DEFAULTS.topmost,
        "animate": DEFAULTS.animate,
        "sound": DEFAULTS.sound,
    }
    head = "# notify.py 配置示例：uv run notify.py --config notify.json\n" \
           "# 支持的 key：title message position duration width dark topmost\n" \
           "#            animate sound stay_top_interval\n" \
           f"# position 写法见 notify.py 顶部文档；留空或删除则用内置默认值（{DEFAULTS.position}）。\n\n"
    return head + json.dumps(body, ensure_ascii=False, indent=4) + "\n"


# --------------------------------------------------------------------------- #
# 绘制
# --------------------------------------------------------------------------- #

def wrap_text(font: tkfont.Font, text: str, max_w: int) -> list[str]:
    """按像素宽度折行（逐字符切分，中英文、长 URL 都能处理）。"""
    max_w = max(max_w, 40)
    lines: list[str] = []
    for para in (text or "").split("\n"):
        cur = ""
        for ch in para:
            if ch.isspace() and not cur:
                continue
            if cur and font.measure(cur + ch) > max_w:
                lines.append(cur)
                cur = "" if ch.isspace() else ch
            else:
                cur += ch
        lines.append(cur)
    return lines


def rounded(cv: tk.Canvas, x0: float, y0: float, x1: float, y1: float, r: float, **kw):
    """在 Canvas 上画一个圆角矩形。"""
    r = min(r, (x1 - x0) / 2, (y1 - y0) / 2)
    pts = [x0 + r, y0, x1 - r, y0, x1, y0, x1, y0 + r,
           x1, y1 - r, x1, y1, x1 - r, y1,
           x0 + r, y1, x0, y1, x0, y1 - r,
           x0, y0 + r, x0, y0, x0 + r, y0]
    return cv.create_polygon(pts, smooth=True, **kw)


def play_sound() -> None:
    try:
        import winsound
        winsound.PlaySound("SystemNotification", winsound.SND_ALIAS)
    except Exception:
        try:
            import winsound
            winsound.MessageBeep(winsound.MB_OK)
        except Exception:
            pass


class Notification:
    """一个置顶弹框：滑入 → 停留 → 淡出，全程保持最上层。"""

    def __init__(self, cfg: Config):
        _init_api()          # 幂等：声明 ctypes 签名
        enable_dpi_aware()   # 必须在创建窗口前，坐标才与显示器一致
        self.cfg = cfg
        self.gone = False
        self._hwnd: int = 0

        self.root = tk.Tk()
        r = self.root
        r.overrideredirect(True)
        r.title(cfg.title)
        r.config(bg=HOLE, cursor="arrow")
        r.report_callback_exception = lambda *a: print(f"[notify] Tk 异常：{a[-1]}", file=sys.stderr)

        self._build_card()

        # 窗口属性：最前 + 透明镂空 + 初始不透明
        r.attributes("-topmost", cfg.topmost)
        r.attributes("-transparentcolor", HOLE)
        r.attributes("-alpha", 1.0)

        # 点击关闭 / 拖拽移动
        self._press_xy: tuple[int, int, int, int] | None = None
        self._dragged = False
        r.bind("<ButtonPress-1>", self._on_press, add="+")
        r.bind("<B1-Motion>", self._on_motion, add="+")
        r.bind("<ButtonRelease-1>", self._on_release, add="+")
        r.bind("<Escape>", lambda _e: self.dismiss(), add="+")
        r.bind("<Return>", lambda _e: self.dismiss(), add="+")

    # -- 卡片布局 ----------------------------------------------------------- #

    def _build_card(self) -> None:
        cfg = self.cfg
        th = THEMES[bool(cfg.dark)]

        title_font = tkfont.Font(family="Segoe UI", size=10, weight="bold")
        body_font = tkfont.Font(family="Segoe UI", size=9)  # Tk 只接受整数磅值

        pad = 14
        text_left = 27
        text_right_pad = 16
        max_w = cfg.width - text_left - text_right_pad

        tl = wrap_text(title_font, cfg.title, max_w) if cfg.title else []
        bl = wrap_text(body_font, cfg.message, max_w)
        lh_t = title_font.metrics("linespace")
        lh_b = body_font.metrics("linespace")
        gap = 5 if tl and bl else 0
        height = max(pad * 2 + lh_t * len(tl) + lh_b * len(bl) + gap, 64)

        cv = tk.Canvas(self.root, width=cfg.width, height=height,
                       bg=HOLE, highlightthickness=0)
        cv.pack()
        self.card_height = height

        rounded(cv, 1, 1, cfg.width - 1, height - 1, 18,
                fill=th["card"], outline=th["border"])
        rounded(cv, 10, pad, 16, height - pad, 3, fill=th["accent"])

        # anchor 必须带 w（"nw"）：只有 "n" 时 x 是文字的水平中心而不是左边界，
        # 长行会往左溢出，被左侧高亮竖条压住并被卡片边缘裁掉。
        y = pad
        for line in tl:
            cv.create_text(text_left, y, text=line, font=title_font,
                           fill=th["title"], anchor="nw")
            y += lh_t
        y += gap
        for line in bl:
            cv.create_text(text_left, y, text=line, font=body_font,
                           fill=th["body"], anchor="nw")
            y += lh_b

    # -- 交互 --------------------------------------------------------------- #

    def _on_press(self, ev):
        self._press_xy = (ev.x_root, ev.y_root, self.root.winfo_x(), self.root.winfo_y())
        self._dragged = False

    def _on_motion(self, ev):
        if not self._press_xy:
            return
        ox, oy, bx, by = self._press_xy
        dx, dy = ev.x_root - ox, ev.y_root - oy
        if abs(dx) + abs(dy) > 4:
            self._dragged = True
        self.root.geometry(f"+{bx + dx}+{by + dy}")

    def _on_release(self, _ev):
        moved = self._dragged
        self._press_xy = None
        self._dragged = False
        if not moved:
            self.dismiss()

    # -- 主流程 ------------------------------------------------------------- #

    def run(self) -> None:
        cfg = self.cfg
        x, y, fx, fy = resolve_position(cfg.position, cfg.width, self.card_height)

        # 先让 Tk 完成布局、再一次性下发「尺寸+落点」。
        # 窗口是 withdrawn 状态下创建的，若只给坐标，Tk 显示时才会去补齐尺寸，
        # 会有肉眼可见的跳一下；先定好尺寸再显示，入场动画也才平滑。
        self.root.update_idletasks()
        self._place(x, y, size=True)
        self._place(fx, fy)

        self._hwnd = top_window_id(self.root)
        if self._hwnd:
            mark_topmost(self._hwnd, WS_EX_TOPMOST | WS_EX_TOOLWINDOW)
            if cfg.topmost:
                bring_front(self._hwnd)
        if cfg.sound:
            play_sound()

        if cfg.animate and self.root.winfo_exists():
            self._slide_in(x, y, fx, fy)
        else:
            self._place(x, y)
            self._start_hold()

        if cfg.topmost and self._hwnd:
            self._start_keep_top()

        try:
            self.root.deiconify()
        except tk.TclError:
            pass
        self.root.mainloop()

    def _place(self, x: int, y: int, size: bool = False) -> None:
        """移动窗口；size=True 时同时显式指定尺寸（仅在窗口首次显示前需要）。"""
        if not self.root.winfo_exists():
            return
        if size:
            self.root.geometry(f"{self.cfg.width}x{int(self.card_height)}+{int(x)}+{int(y)}")
        else:
            self.root.geometry(f"+{int(x)}+{int(y)}")

    def _slide_in(self, x, y, fx, fy) -> None:
        steps = 10
        gap = SLIDE_MS / steps

        def step(i: int) -> None:
            if self.gone or not self.root.winfo_exists():
                return
            k = i / steps
            ease = 1 - (1 - k) ** 3  # ease-out cubic
            self._place(fx + (x - fx) * ease, fy + (y - fy) * ease)
            if k < 1:
                self.root.after(int(gap), step, i + 1)
            else:
                self._start_hold()

        self.root.after(int(gap), step, 1)

    def _start_hold(self) -> None:
        if self.cfg.duration > 0 and self.root.winfo_exists():
            self.root.after(int(self.cfg.duration * 1000), self._fade_out)

    def _fade_out(self, step: int = 0, total: int = 12) -> None:
        if self.gone or not self.root.winfo_exists():
            return
        alpha = max(0.0, 1 - step / total)
        try:
            self.root.attributes("-alpha", alpha)
        except tk.TclError:
            pass
        if alpha > 0:
            self.root.after(int(FADE_MS / total), self._fade_out, step + 1, total)
        else:
            self.dismiss()

    def _start_keep_top(self) -> None:
        """开守护线程周期性重抢顶层。

        这里不能用 root.after()：after 回调在窗口销毁后会泄漏到同进程的下一个 Tk
        解释器，报 "invalid command name ..._keep_top"（--demo 连续弹窗时会刷屏）。
        mark_topmost 只是纯 Win32 调用，从其他线程调是安全的。
        """
        threading.Thread(target=self._keep_top_loop, name="notify-keep-top", daemon=True).start()

    def _keep_top_loop(self) -> None:
        while not self.gone:
            mark_topmost(self._hwnd, 0)
            time.sleep(self.cfg.stay_top_interval)

    def dismiss(self) -> None:
        if self.gone:
            return
        self.gone = True
        try:
            self.root.destroy()
        except tk.TclError:
            pass


# --------------------------------------------------------------------------- #
# 命令行
# --------------------------------------------------------------------------- #

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="notify.py",
        description="屏幕顶层弹框提醒（默认右下角，置顶覆盖全屏窗口）",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="示例:\n"
               "  uv run notify.py\n"
               "  uv run notify.py -m \"构建完成\" -t \"CI\" --duration 8\n"
               "  uv run notify.py -p top-center --dark --sound\n"
               "  uv run notify.py -p 120,200 --stay\n"
               "  uv run notify.py --demo",
    )
    p.add_argument("-t", "--title", help=f"标题（默认 {DEFAULTS.title!r}）")
    p.add_argument("-m", "--message", help=f"正文内容（默认 {DEFAULTS.message!r}）")
    p.add_argument("-p", "--position", metavar="POSITION",
                   help=f"位置：方位名 / x,y / 方位:偏移（默认 {DEFAULTS.position!r}）")
    p.add_argument("-d", "--duration", type=float, metavar="秒",
                   help=f"显示时长，0 表示常驻（默认 {DEFAULTS.duration}）")
    p.add_argument("-w", "--width", type=int, metavar="像素",
                   help=f"卡片宽度（默认 {DEFAULTS.width}）")
    p.add_argument("--dark", action="store_true", help="暗色主题")
    p.add_argument("--no-topmost", action="store_true", help="不强制置顶（调试用）")
    p.add_argument("--no-animate", action="store_true", help="关闭滑入/淡出动画")
    p.add_argument("--sound", action="store_true", help="播放提示音")
    p.add_argument("--stay", action="store_true", help="常驻直到点击或按 Esc（同 --duration 0）")
    p.add_argument("--config", metavar="PATH",
                   help="JSON 配置文件路径（也可用环境变量 NOTIFY_CONFIG）")
    p.add_argument("--write-config", metavar="PATH",
                   help="生成一份样例配置文件后退出")
    p.add_argument("--demo", action="store_true", help="依次演示全部 9 个位置")
    return p


def build_config(args: argparse.Namespace) -> Config:
    cfg = Config(**load_config_file(args.config))
    for key in ("title", "message", "position", "duration", "width", "dark", "sound"):
        val = getattr(args, key, None)
        if val is not None:
            setattr(cfg, key, val)
    if args.no_topmost:
        cfg.topmost = False
    if args.no_animate:
        cfg.animate = False
    if args.stay:
        cfg.duration = 0
    cfg.width = max(180, min(cfg.width, 1200))
    cfg.duration = max(0.0, cfg.duration)
    cfg.stay_top_interval = max(0.05, cfg.stay_top_interval)
    return cfg


def run_demo() -> None:
    print("依次演示各位置（每个约 2 秒）：")
    for pos in POSITIONS:
        cfg = replace(DEFAULTS, position=pos, duration=2.0, dark=pos == "bottom-right",
                      message=f"位置：{pos}\n点击或按 Esc 可提前关闭。")
        print(f"  -> {pos}")
        Notification(cfg).run()
    print("演示结束。")


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    if args.write_config:
        out = Path(args.write_config)
        out.write_text(sample_config(), encoding="utf-8")
        print(f"已生成配置文件：{out}")
        return 0

    if args.demo:
        run_demo()
        return 0

    cfg = build_config(args)
    print(f"[notify] 位置={cfg.position} 时长={cfg.duration}s 宽={cfg.width}px "
          f"暗色={cfg.dark} 置顶={cfg.topmost} 声音={cfg.sound}")
    print("[notify] 提示：独占式硬件全屏的游戏画面无法被任何窗口覆盖。")
    Notification(cfg).run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
