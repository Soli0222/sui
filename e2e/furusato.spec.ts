import { expect, test } from "./helpers/test";
import { navigateTo, waitForReload } from "./helpers/actions";
import { seedDonation, seedSalary } from "./helpers/db";
import { getYear } from "./helpers/scenario";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: "JPY",
    maximumFractionDigits: 0,
  }).format(value);
}

const scenarioYear = getYear();
const previousScenarioYear = scenarioYear - 1;

test("creates a donation and shows annual total", async ({ page }) => {
  await navigateTo(page, "/furusato");
  await page.getByLabel("年を選択").selectOption(String(scenarioYear));

  await page.getByRole("button", { name: "寄付を追加" }).click();
  await page.getByLabel("寄付先 *").fill("Furusato City");
  await page.getByLabel("金額 *").fill("20000");
  await page.getByLabel("寄付日 *").fill(`${scenarioYear}-05-10`);
  await page.getByLabel("メモ").fill("Rice set");

  await page.getByRole("dialog").getByRole("button", { name: "寄付を追加" }).click();
  await waitForReload(page);

  const listCard = page.getByRole("heading", { name: "寄付一覧" }).locator("../..");
  const row = listCard.getByRole("listitem").filter({ hasText: /Furusato City/ });
  await expect(row).toContainText(formatCurrency(20000));

  await expect(page.getByText(`${scenarioYear}年の寄付合計`).locator("../..")).toContainText(
    formatCurrency(20000),
  );
});

test("edits and deletes a donation", async ({ page }) => {
  await seedDonation({
    recipient: "Old City",
    amount: 10000,
    donatedOn: new Date(`${scenarioYear}-03-15T00:00:00.000Z`),
  });

  await navigateTo(page, "/furusato");
  await page.getByLabel("年を選択").selectOption(String(scenarioYear));

  const row = page.getByRole("listitem").filter({ hasText: /Old City/ });
  await row.getByRole("button", { name: /を編集/ }).click();
  await page.getByRole("dialog").getByLabel("金額 *").fill("15000");
  await page.getByRole("dialog").getByRole("button", { name: "変更を保存" }).click();
  await waitForReload(page);

  const listCard = page.getByRole("heading", { name: "寄付一覧" }).locator("../..");
  const updatedRow = listCard.getByRole("listitem").filter({ hasText: /Old City/ });
  await expect(updatedRow).toContainText(formatCurrency(15000));

  await updatedRow.getByRole("button", { name: /を削除/ }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await waitForReload(page);

  await expect(page.getByText("Old City")).toHaveCount(0);
});

test("switches year and shows annual summary", async ({ page }) => {
  await seedDonation({
    recipient: "Previous Year",
    amount: 10000,
    donatedOn: new Date(`${previousScenarioYear}-12-31T00:00:00.000Z`),
  });
  await seedDonation({
    recipient: "Current Year",
    amount: 30000,
    donatedOn: new Date(`${scenarioYear}-01-01T00:00:00.000Z`),
  });

  await navigateTo(page, "/furusato");
  await page.getByLabel("年を選択").selectOption(String(scenarioYear));

  await expect(page.getByText(`${scenarioYear}年の寄付合計`).locator("../..")).toContainText(
    formatCurrency(30000),
  );

  await page.getByLabel("年を選択").selectOption(String(previousScenarioYear));
  await waitForReload(page);

  await expect(page.getByText(`${previousScenarioYear}年の寄付合計`).locator("../..")).toContainText(
    formatCurrency(10000),
  );
});

const warningText =
  "令和7年分の税制に基づく概算です。調整控除等は考慮していません。正確な上限額は各自治体・税務署等で確認してください。";

test("calculates and updates the furusato simulation from salary and donations", async ({ page }) => {
  await seedSalary({
    paidOn: new Date(`${scenarioYear}-01-15T00:00:00.000Z`),
    kind: "salary",
    grossAmount: 300_000,
    baseSalary: 290_000,
    commutingAllowance: 10_000,
    healthInsurance: 45_000,
  });
  await seedDonation({
    recipient: "Furusato City",
    amount: 30_000,
    donatedOn: new Date(`${scenarioYear}-04-01T00:00:00.000Z`),
  });

  await navigateTo(page, "/furusato");
  await page.getByLabel("年を選択").selectOption(String(scenarioYear));

  const simulation = page.locator("section[aria-labelledby='furusato-simulation-title']");

  await simulation.getByText(formatCurrency(34_652)).waitFor();

  await expect(simulation.getByText(`${scenarioYear}年の上限額目安`).locator("..")).toContainText(
    formatCurrency(34_652),
  );
  await expect(simulation.getByText("寄付済み").locator("..")).toContainText(formatCurrency(30_000));
  await expect(simulation.getByText("残り寄付可能額").locator("..")).toContainText(
    formatCurrency(4_652),
  );
  await expect(simulation.getByText(warningText)).toBeVisible();

  await page.getByText("見込みと控除の内訳").click();
  await expect(page.getByText("給与・賞与の実績").locator("..")).toContainText(formatCurrency(290_000));
  await expect(page.getByText("給与収入見込み").locator("..")).toContainText(formatCurrency(3_480_000));
  await expect(page.getByText("社会保険料見込み").locator("..")).toContainText(formatCurrency(540_000));

  await simulation.getByText("見込み条件").click();
  await simulation.getByLabel("未支給賞与の見込み額面").fill("600000");
  await simulation.getByLabel("給与以外の所得金額").fill("100000");
  await simulation.getByLabel("その他の所得控除").fill("50000");
  await simulation.getByRole("button", { name: "条件を保存して再計算" }).click();

  await simulation.getByText(formatCurrency(44_640)).waitFor();

  await expect(simulation.getByText(`${scenarioYear}年の上限額目安`).locator("..")).toContainText(
    formatCurrency(44_640),
  );
  await expect(simulation.getByText("残り寄付可能額").locator("..")).toContainText(
    formatCurrency(14_640),
  );
});

test("aligns the assumption inputs on the same row", async ({ page }) => {
  await seedSalary({
    paidOn: new Date(`${scenarioYear}-01-15T00:00:00.000Z`),
    kind: "salary",
    grossAmount: 300_000,
    healthInsurance: 45_000,
  });

  await navigateTo(page, "/furusato");
  await page.getByLabel("年を選択").selectOption(String(scenarioYear));

  const simulation = page.locator("section[aria-labelledby='furusato-simulation-title']");
  await simulation.getByText("見込み条件").click();

  const tops = await Promise.all(
    ["未支給賞与の見込み額面", "給与以外の所得金額", "その他の所得控除"].map(
      async (label) => {
        const input = simulation.getByLabel(label);
        await expect(input).toBeVisible();
        const box = await input.boundingBox();
        expect(box).not.toBeNull();
        return box!.y;
      },
    ),
  );

  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
});
