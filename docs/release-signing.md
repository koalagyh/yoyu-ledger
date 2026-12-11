# 发布签名与密钥保管

上架用的发布包必须用固定签名，否则以后更新会被商店当成另一个应用。

## 当前密钥状态

- 密钥库：`android/app/yoyu-release.jks`（**已在 .gitignore，绝不提交到任何仓库**）
- 别名：`yoyu`
- 密码：写在 `android/local.properties` 的 `release.keystore.password`（该文件也已被忽略）
- 证书 DN：`CN=Yoyu Ledger, OU=Personal, O=Personal, L=Unknown, ST=Unknown, C=CN`
- 有效期：10000 天
- SHA-1：`36018F5940AA6A8D8F86D5557E5C6132048494D6`
- SHA-256：`4A3FCA318DE1D741ABDF8DB2721F704E17A78678C110161E0B138A690EE73D6D`

App 备案和以后换设备打包，都会用到 SHA-1 / SHA-256，记进自己的密码管理器。

## 备份（现在就做）

1. 把 `android/app/yoyu-release.jks` 复制一份到**离线介质**（U 盘 / 密码管理器的文件附件）。
2. 把 `android/local.properties` 里 `release.keystore.password` 的值也单独记下来。
3. 两者缺一不可：丢 keystore 就永远无法给这个应用出更新包，只能换个包名重新上架。

## 打包

```bash
bash scripts/build-apk.sh release
# 产物复制到 dist/有余-v2.13.0-release.apk
```

构建脚本会先同步前端资源。release 包只有在检测到本地 keystore 时才会签名；没有 keystore 时不会偷偷退回 debug 签名，而是产出未签名包，避免误传。

验证签名：

```bash
$ANDROID_HOME/build-tools/34.0.0/apksigner verify --print-certs dist/有余-v2.13.0-release.apk
```

## 换电脑时

从备份恢复 `yoyu-release.jks`，在 `android/local.properties` 里追加三行（密码用你备份的那个）：

```properties
release.keystore.file=app/yoyu-release.jks
release.keystore.password=你的密码
release.keystore.alias=yoyu
```

`local.properties` 里的 `sdk.dir` 按新机器的 Android SDK 路径改。
