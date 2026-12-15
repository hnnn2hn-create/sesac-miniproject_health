// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 웹 푸시 시험 발송 로직.
import { describe, expect, it } from "vitest";
import {
  planOffsets,
  runSends,
  spikeConfig,
  spikeRequestSchema,
  statusOf,
  verifySpikeSecret,
  type SpikePayload,
} from "@/lib/spike/push";

const SECRET = "abcdefghijkl1234";
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "BPk", auth: "xyz" },
};

describe("S-07 웹 푸시 시험", () => {
  it("시험 비밀번호가 맞을 때만 통과하고, 서버 비밀이 짧거나 없으면 모두 거부한다", () => {
    expect(verifySpikeSecret(SECRET, SECRET)).toBe(true);
    expect(verifySpikeSecret("wrong", SECRET)).toBe(false);
    expect(verifySpikeSecret("", SECRET)).toBe(false);
    expect(verifySpikeSecret(123, SECRET)).toBe(false);
    expect(verifySpikeSecret("short", "short")).toBe(false);
    expect(verifySpikeSecret(SECRET, undefined)).toBe(false);
  });

  it("환경 변수 3개가 모두 있어야 설정이 열린다", () => {
    expect(spikeConfig({ VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "q", PUSH_SPIKE_SECRET: SECRET })).toEqual({
      publicKey: "p",
      privateKey: "q",
      secret: SECRET,
    });
    expect(spikeConfig({ VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "q" })).toBeNull();
    expect(spikeConfig({ VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "q", PUSH_SPIKE_SECRET: "short" })).toBeNull();
  });

  it("요청 형식: https 구독 주소만 받는다", () => {
    const ok = { password: SECRET, mode: "five", runId: "abc123", subscription };
    expect(spikeRequestSchema.safeParse(ok).success).toBe(true);
    const http = { ...ok, subscription: { ...subscription, endpoint: "http://example.com/x" } };
    expect(spikeRequestSchema.safeParse(http).success).toBe(false);
    expect(spikeRequestSchema.safeParse({ ...ok, mode: "many" }).success).toBe(false);
    expect(spikeRequestSchema.safeParse({ ...ok, runId: "../x" }).success).toBe(false);
  });

  it("5번 보내기는 10초 뒤부터 10초 간격(50초 안에 끝남), 410 확인은 바로 1번", () => {
    expect(planOffsets("five")).toEqual([10_000, 20_000, 30_000, 40_000, 50_000]);
    expect(planOffsets("once")).toEqual([0]);
  });

  it("예정 시각마다 발송 시각을 담아 보내고, 실패해도 나머지를 보내며 상태 코드를 남긴다", async () => {
    let clock = 1_000_000;
    const sleeps: number[] = [];
    const sent: SpikePayload[] = [];
    const results = await runSends(
      { mode: "five", runId: "run001", subscription },
      {
        now: () => clock,
        sleep: async (ms) => {
          sleeps.push(ms);
          clock += ms;
        },
        send: async (_sub, payload) => {
          const parsed = JSON.parse(payload) as SpikePayload;
          sent.push(parsed);
          clock += 100;
          if (parsed.n === 3) throw Object.assign(new Error("gone"), { statusCode: 410 });
          return { statusCode: 201 };
        },
      },
    );
    expect(sleeps).toEqual([10_000, 9_900, 9_900, 9_900, 9_900]);
    expect(sent.map((p) => [p.n, p.total, p.sentAt - 1_000_000])).toEqual([
      [1, 5, 10_000],
      [2, 5, 20_000],
      [3, 5, 30_000],
      [4, 5, 40_000],
      [5, 5, 50_000],
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 410, 201, 201]);
    expect(statusOf(new Error("network"))).toBeNull();
  });
});
