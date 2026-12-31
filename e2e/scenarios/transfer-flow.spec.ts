import { expect, test } from "../helpers/test";
import { fillAndSubmitAccountForm, navigateTo, waitForReload } from "../helpers/actions";
import { formatCurrency, getDate } from "../helpers/scenario";

test("keeps the total balance unchanged while reflecting transfers across accounts", async ({ page }) => {
  await navigateTo(page, "/accounts");

  await fillAndSubmitAccountForm(page, {
    name: "メイン口座",
    balance: 500000,
    sortOrder: 1,
  });
  await waitForReload(page);

  await fillAndSubmitAccountForm(page, {
    name: "貯蓄口座",
    balance: 100000,
    sortOrder: 2,
  });
  await waitForReload(page);

  await navigateTo(page, "/transactions");

  await page.getByRole("button", { name: "取引を追加" }).click();
  await page.getByLabel("内容").fill("口座移動");
  await page.getByLabel("対象口座").selectOption({ label: "メイン口座 (JPY)" });
  await page.getByRole("radio", { name: "振替" }).click();
  await page.getByLabel("金額").fill("100000");
  await page.getByLabel("取引日").fill(getDate(0));
  await page.getByLabel("振替先口座").selectOption({ label: "貯蓄口座 (JPY)" });
  await page.getByRole("dialog").getByRole("button", { name: "取引を追加" }).click();
  await waitForReload(page);

  await expect(page.getByRole("row", { name: /口座移動/ }).first()).toContainText("メイン口座 -> 貯蓄口座");

  await navigateTo(page, "/accounts");
  await expect(page.getByText("メイン口座", { exact: true }).locator("xpath=ancestor::tr | ancestor::li")).toContainText(formatCurrency(400000));
  await expect(page.getByText("貯蓄口座", { exact: true }).locator("xpath=ancestor::tr | ancestor::li")).toContainText(formatCurrency(200000));

  await navigateTo(page, "/");
  await expect(page.getByRole("heading", { name: "可処分残高（全口座）" }).locator("..")).toContainText(formatCurrency(600000));
});
