#!/usr/bin/env bash
# 用索引状态判断每个增量要准备哪些文档。
set -u
fail=0
root="docs/increments"
index="$root/README.md"
[ -d "$root" ] || { echo "缺少目录 $root"; exit 1; }

if [ ! -f "$index" ]; then
  echo "缺少索引文件 $index"
  fail=1
fi

for dir in "$root"/*/; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  if ! [[ "$name" =~ ^[0-9]{3}-[a-z0-9-]+$ ]]; then
    echo "命名不合规: $name"
    fail=1
  fi

  [ -f "$index" ] || continue
  if ! status=$(awk -F '[[:blank:]]*[|][[:blank:]]*' -v name="$name" '
    $1 == "" && NF >= 5 && $2 "-" $3 == name {
      print $4
      found = 1
      exit
    }
    END { if (!found) exit 1 }
  ' "$index"); then
    echo "索引缺失: $name"
    fail=1
    continue
  fi

  # 文档按 spec → plan → tasks 顺序生成，允许缺后面的，不能跳前面的。
  # done 要求三份齐备：代码和验收都已完成。
  case "$status" in
    planned | in-progress | done) required=(spec.md) ;;
    abandoned) continue ;;
    *)
      echo "索引状态不合规: $name ($status)"
      fail=1
      continue
      ;;
  esac

  for f in plan.md tasks.md; do
    [ -f "$dir$f" ] && required+=("$f")
  done

  if [ "$status" = done ]; then
    required=(spec.md plan.md tasks.md)
  fi

  for f in "${required[@]}"; do
    if [ ! -f "$dir$f" ]; then
      echo "缺少文件: $dir$f"
      fail=1
    fi
  done

  # 文件顺序靠前却缺失，说明跳过了前一阶段。
  if [ -f "$dir/tasks.md" ] && [ ! -f "$dir/plan.md" ]; then
    echo "顺序错误: $name 有 tasks.md 但缺 plan.md"
    fail=1
  fi
  if [ -f "$dir/plan.md" ] && [ ! -f "$dir/spec.md" ]; then
    echo "顺序错误: $name 有 plan.md 但缺 spec.md"
    fail=1
  fi
done

[ "$fail" -eq 0 ] && echo "文档结构校验通过" || echo "文档结构校验失败"
exit "$fail"
