# notify.py

Windows 屏幕顶层弹框提醒，外观仿系统通知卡片。运行后在屏幕上弹出一张圆角卡片，**始终位于所有窗口之上**，包括浏览器 F11 全屏和视频播放器的全屏页面。

纯 Python 标准库实现（`tkinter` + `ctypes`），零第三方依赖，不需要编译或额外安装。

## 环境要求

- Windows 10 及以上（`ctypes.windll`，`PER_MONITOR_AWARE_V2` 需要 Win10 1703+，更低版本自动降级）
- Python ≥ 3.10，自带 `tkinter`
- [uv](https://docs.astral.sh/uv/)

## 快速开始

```bash
uv run notify.py                     # 默认内容，右下角，6 秒后自动消失
uv run notify.py -m "构建完成" -t "CI" -d 8
uv run notify.py -p top-center --dark --sound
uv run notify.py -p "bottom-right:40,60" --stay
```

第一次运行会自动创建 `.venv` 和 `uv.lock`。

## 命令参数

| 参数 | 说明 | 默认值 |
|---|---|---|
| `-t`, `--title` | 卡片标题 | `系统通知` |
| `-m`, `--message` | 正文内容，支持换行 | `这是一条测试提醒，弹框默认出现在屏幕右下角。` |
| `-p`, `--position` | 弹框位置，写法见下节 | `bottom-right` |
| `-d`, `--duration` | 显示时长（秒），`0` 表示常驻 | `6` |
| `-w`, `--width` | 卡片宽度（像素，取值 180–1200） | `340` |
| `--dark` | 暗色主题 | 亮色 |
| `--stay` | 常驻，直到点击或按 Esc | 同 `--duration 0` |
| `--sound` | 弹出时播放 Windows 系统通知音 | 关 |
| `--no-animate` | 关闭入场滑入 / 出场淡出动画 | 开 |
| `--no-topmost` | 不强制置顶（仅调试用） | 置顶 |
| `--config PATH` | 读取 JSON 配置作为默认值 | 无 |
| `--write-config PATH` | 生成一份样例配置后退出 | 无 |
| `--demo` | 依次演示 9 个位置 | 无 |

优先级：内置默认值 < 配置文件 < 命令行参数。

> 命令行只能覆盖 `title / message / position / duration / width / dark / sound`，
> `topmost`、`animate`、`stay_top_interval` 只能通过配置文件调整。

## 位置写法

三种写法任选：

```bash
# 1. 方位名（9 个）
uv run notify.py -p top-left
uv run notify.py -p center
uv run notify.py -p bottom-right

# 2. 绝对坐标：弹框左上角的屏幕坐标
uv run notify.py -p 120,200

# 3. 方位 + 偏移：离边缘的像素距离
uv run notify.py -p "bottom-right:40,60"   # 离右 40px、离下 60px
uv run notify.py -p "top-right:80"         # 只写第一个数字 = 水平偏移
```

- 方位名：`top-left` / `top-center` / `top-right` / `left` / `center` / `right`
  / `bottom-left` / `bottom-center` / `bottom-right`
- 默认离边缘 24px；坐标会被夹在屏幕工作区内（排除任务栏），不会跑到屏幕外
- 多显示器：方位名跟随**鼠标当前所在的显示器**，绝对坐标按坐标点所在显示器计算

## 配置文件

先用 `--write-config` 生成一份带注释的样例：

```bash
uv run notify.py --write-config notify.json
uv run notify.py --config notify.json
```

也可以靠环境变量，不必每次带参数：

```bash
export NOTIFY_CONFIG=notify.json     # Windows cmd: set NOTIFY_CONFIG=notify.json
uv run notify.py -m "只覆盖正文这一项"
```

配置文件是普通 JSON，可带 `#` 注释行（会被自动剥掉），可只写要覆盖的项。
支持全部 10 个字段：`title` `message` `position` `duration` `width` `dark`
`topmost` `animate` `sound` `stay_top_interval` —— 生成的样例里省略了最后一个，需要时自己加上即可。

未知字段会打印警告并忽略，配置缺失或 JSON 格式错误时回退到内置默认值，不会报错退出。

## 交互

- **点击卡片任意位置**：关闭
- **按住拖动**：移动卡片，不会误关闭（位移超过 4px 即判定为拖动）
- **Esc / Enter**：关闭
- 卡片不占用任务栏，也不出现在 Alt-Tab 列表里

## 实现要点

- 置顶：窗口打 `HWND_TOPMOST` + `WS_EX_TOPMOST`，并由一个守护线程每 250 毫秒重新 `SetWindowPos`，
  所以别的程序连续抢层也压不过它
- 无边框 + 圆角：`overrideredirect` 配合 `-transparentcolor` 挖空卡片轮廓外的区域
- 动画：入场 240ms 从屏幕外滑入（三次缓出），出场 200ms 淡出
- 字体：Segoe UI，标题 10pt 粗体，正文 9pt；按像素宽度自动折行，中文、长 URL 都能切

## 已知限制

**独占式硬件全屏的游戏画面无法覆盖。** 那种全屏不经过窗口系统，渲染在独立的显示层上，
任何软件窗口都压不过去。浏览器 F11、视频播放器的窗口化全屏、桌面窗口化的应用都没问题。

其他情况下脚本启动时会打印一句同样的提示。

## 常见问题

**弹框没有出现在预期位置？**
绝对坐标是按屏幕左上角 (0,0) 算的；多显示器下方位名认的是鼠标所在的屏幕，不是主屏。

**想让通知一直挂着不自动消失？**
`--stay` 或 `-d 0`，关掉靠点击、拖动后松开无效、Esc / Enter。

**默认正文折成了两行？**
默认卡片宽 340px，在 125% 缩放下每行约容 19 个汉字。加宽即可：`-w 420`；
也可以缩短默认文案（见 `notify.py` 里 `Config.message`）。

**需要同时弹多条？**
每条通知是一个独立进程，并行开多个就行，各自的位置互不冲突：

```bash
uv run notify.py -p top-right -m "编译通过" &
uv run notify.py -p bottom-right -m "测试通过" &
```

## 项目文件

| 文件 | 说明 |
|---|---|
| `notify.py` | 脚本本体，约 620 行，纯标准库 |
| `pyproject.toml` | uv 项目定义，`dependencies = []` |
| `uv.lock` | 首次运行自动生成 |
