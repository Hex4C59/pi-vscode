// 权限切换属性测试：生成模式和迟到事件，检查会话目标与串行持有规则。
import fc from "fast-check";
import { expect, test } from "vitest";
import { flushPermissions, permissionSession, type Mode } from "../fixtures/permissionSession";

const mode = fc.constantFrom<Mode>("read_only", "confirm", "auto");

test("PERMISSION-P02 切换只在空闲启动，等待退出且旧事件不改新模式", async () => {
  await fc.assert(
    fc.asyncProperty(
      mode,
      fc.boolean(),
      fc.array(mode, { minLength: 1, maxLength: 8 }),
      async (initial, fileExists, choices) => {
        const f = permissionSession(initial, fileExists);
        try {
          await f.session.connect();
          let applied = initial;
          expect(f.launches[0].mode, "启动应传入所选模式").toBe(initial);
          for (const selected of choices) {
            const old = f.launches.at(-1)!;
            old.emit({ type: "agent_start" });
            f.change(selected);
            await flushPermissions();
            expect(f.launches.at(-1)).toBe(old);
            expect(f.permissions()).toEqual({ selected: applied, applied });
            old.emit({ type: "agent_settled", aborted: false });
            old.holdExit = true;
            f.change(selected);
            await flushPermissions();
            if (selected !== applied) {
              expect(old.disposed).toBe(true);
              expect(f.launches.at(-1)).toBe(old);
              expect(f.permissions()).toEqual({ selected, applied: undefined });
              old.release();
              await flushPermissions();
              const current = f.launches.at(-1)!;
              expect(current).not.toBe(old);
              expect(current.target).toEqual(
                fileExists
                  ? { kind: "file", path: "/sessions/a.jsonl" }
                  : { kind: "id", id: "session-a" },
              );
              old.emit({ type: "process_exit", message: "旧进程退出" });
              old.emit({ type: "agent_start" });
            } else expect(old.disposed).toBe(false);
            applied = selected;
            expect(f.permissions()).toEqual({ selected, applied });
            expect(f.session.getSnapshot().status.phase).toBe("idle");
            expect(f.session.getSnapshot().status.session?.id).toBe("session-a");
          }
        } finally {
          await f.close();
        }
      },
    ),
    {
      numRuns: 300,
      ...(process.env.FC_SEED ? { seed: Number(process.env.FC_SEED) } : {}),
      ...(process.env.FC_PATH ? { path: process.env.FC_PATH } : {}),
    },
  );
});
