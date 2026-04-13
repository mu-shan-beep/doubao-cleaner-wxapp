# 豆包去水印 微信小程序

基于原版 [doubao-watermark-remover](https://github.com/yun520-1/doubao-watermark-remover) 的微信小程序版本。

## 功能特性

- ✅ 自动识别并去除豆包 AI 生成的水印
- ✅ 三段式水印追踪 (0-4秒右下 → 3-7秒左中 → 6-10秒右上)
- ✅ AI 语音识别 (FunASR)
- ✅ 自动生成网红风格字幕
- ✅ 字幕烧录到视频

## 项目结构

```
doubao-watermark-miniprogram/
├── cloudfunctions/          # 云开发云函数
│   ├── asr/                # 语音识别云函数
│   ├── subtitleBurn/       # 字幕烧录云函数
│   └── watermarkRemoval/   # 水印去除云函数
├── pages/                  # 小程序页面
│   ├── index/              # 首页 - 选择视频和选项
│   ├── process/            # 处理中页面
│   └── result/             # 结果页面
├── utils/                  # 工具函数
│   ├── watermarkRemover.js # 水印去除算法
│   ├── util.js             # 通用工具
│   └── config.js           # 配置文件
└── static/                 # 静态资源
    ├── logo.png
    ├── add-video.png
    ├── save.png
    ├── share.png
    └── share-image.png
```

## 快速开始

### 1. 配置云开发环境

1. 登录 [微信公众平台](https://mp.weixin.qq.com/)
2. 开通云开发服务
3. 获取云环境 ID
4. 修改 `project.config.json` 中的 `appid`
5. 修改 `app.js` 中的 `env` 为你的云环境 ID

### 2. 部署云函数

```bash
# 安装云函数依赖
cd cloudfunctions/asr
npm install

cd ../subtitleBurn
npm install

cd ../watermarkRemoval
npm install

# 在微信开发者工具中右键云函数文件夹，选择"上传并部署"
```

### 3. 添加静态资源

在 `static/` 目录下添加以下图片资源：
- `logo.png` - App 图标 (建议 200x200)
- `add-video.png` - 添加视频图标
- `save.png` - 保存图标
- `share.png` - 分享图标
- `share-image.png` - 分享卡片图片

### 4. 配置 FunASR (可选)

云函数 `asr` 需要连接 FunASR 服务。可以使用：
- [阿里云 FunASR](https://help.aliyun.com/document_detail/261167.html)
- [腾讯云云函数](https://cloud.tencent.com/product/scf) 部署 FunASR

## 技术架构

```
┌─────────────────────────────────────────────────────┐
│                    小程序端                          │
├─────────────────────────────────────────────────────┤
│  视频选择 → Canvas水印处理 → 云存储上传              │
│                                                      │
│  (watermarkRemover.js - 纯前端水印去除算法)          │
└─────────────────────────────────────────────────────┘
                          ↓
┌─────────────────────────────────────────────────────┐
│                   微信云开发                         │
├─────────────────────────────────────────────────────┤
│  watermarkRemoval 云函数 → FFmpeg delogo            │
│  asr 云函数 → FunASR 语音识别                       │
│  subtitleBurn 云函数 → FFmpeg ASS字幕烧录           │
└─────────────────────────────────────────────────────┘
```

## 水印去除算法

采用三段式水印追踪策略，针对豆包 AI 视频特点：

| 时间段 | 位置 | 坐标 |
|--------|------|------|
| 0-4秒 | 右下角 | (510, 1170) |
| 3-7秒 | 左中 | (20, 600) |
| 6-10秒 | 右上角 | (510, 20) |

前端算法实现：
1. Canvas 逐帧读取视频
2. Canny 边缘检测 + Sobel 梯度检测
3. Telea 修复算法 + 边缘保护混合
4. 输出清洁视频帧

## 开发说明

### 前端水印去除限制

由于微信小程序的限制，前端水印去除算法较为简化。如需高质量效果，建议：
1. 使用云函数 `watermarkRemoval` 进行服务端处理
2. 或启用混合处理模式

### 云函数超时配置

建议将云函数超时时间设置为：
- `watermarkRemoval`: 300s
- `asr`: 300s
- `subtitleBurn`: 300s

## 许可证

MIT License

## 参考项目

- [doubao-watermark-remover](https://github.com/yun520-1/doubao-watermark-remover) - 原版 Python 项目
- [seedance-2.0-watermark-remover](https://github.com/SamurAIGPT/seedance-2.0-watermark-remover) - 水印去除算法参考
