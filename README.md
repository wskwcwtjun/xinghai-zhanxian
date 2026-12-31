# 星骸战线

沙罗曼蛇式横版战机游戏（10 关全横版），10 关，高清素材，9 格能量槽、僚机、蓄力冲击波、核弹。

在线玩：https://xinghai-zhanxian.pages.dev

## 本地运行

素材图以 base64 文本存放在 `assets-b64/`（连接器推送限制），先还原：

```bash
python3 restore-assets.py
python3 -m http.server 8000
# 打开 http://localhost:8000
```

## 部署

```bash
wrangler pages deploy . --project-name=xinghai-zhanxian --branch=main
```
