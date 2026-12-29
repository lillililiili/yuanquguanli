"""把后端 jar 里只给开发用的东西去掉：本机配置、假数据、过闸模拟器。"""
import re
import sys
import zipfile

DEV_ONLY = re.compile(r"^BOOT-INF/classes/(application-dev\.yml|db/devdata/.*|.*/AccessSimulator(\$.*)?\.class)$")

src, dst = sys.argv[1:3]
removed = []
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst, "w") as b:
    for info in a.infolist():
        if DEV_ONLY.match(info.filename):
            removed.append(info.filename)
        else:
            b.writestr(info, a.read(info), compress_type=info.compress_type)  # 依赖包不能压缩，照原样放
assert any("application-dev" in n for n in removed) and any("devdata/R__" in n for n in removed), "没找到开发配置，路径变了"
print(f"去掉 {len(removed)} 个开发用文件")
