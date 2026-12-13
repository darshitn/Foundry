async function backpackTrials({ page, assert, checkpoint }) {
  const bag = page.getByRole("article", { name: "Black canvas backpack A" });
  const answer = bag.getByRole("textbox");
  await answer.fill("black backpack");
  await answer.press("Enter");
  await page.getByRole("status").filter({ hasText: "did not verify" }).waitFor();
  await page.waitForFunction(() => {
    const focused = document.activeElement;
    return focused?.name === "answer" && focused.value === "" &&
      !focused.form?.querySelector("button").disabled;
  });
  await checkpoint("rejected");
  await answer.fill("violet notebook");
  await answer.press("Enter");
  const pickup = bag.getByLabel("Practice the finder’s handoff");
  await pickup.fill(await bag.locator(".code").innerText());
  await pickup.press("Enter");
  await bag.getByText("Pickup completed. The code has expired.").waitFor();
  await page.reload();
  await bag.getByText("Pickup completed. The code has expired.").waitFor();
  await page.getByText("Pickup complete", { exact: true }).waitFor();
  await checkpoint("recovered");
  assert.equal(await page.locator(".code").count(), 0);
  await page.getByRole("button", { name: "Replay with identical clues" }).click();
  await page.getByText(/Identical-clue trial/).waitFor();
  await answer.fill("violet notebook");
  await answer.press("Enter");
  await page.getByRole("status").filter({ hasText: /both claims are held/i }).waitFor();
  await page.getByText(/No pickup code was issued/).waitFor();
  assert.equal(await page.locator(".code").count(), 0);
  await page.getByText("Both claims held", { exact: true }).waitFor();
  await checkpoint("held");
  await page.getByText("2 of 2 observed this visit").waitFor();
  await page.getByRole("button", { name: "Restart original case" }).press("Enter");
  await page.getByRole("button", { name: "Verify claim" }).nth(1).waitFor();
  assert.equal(await page.locator(".case input").first().inputValue(), "");
}

module.exports = async function rehearse(context) {
  await context.page.getByText("Your casebook is empty").waitFor();
  await context.page.locator('#desk-cases a[href="#lab/backpacks"]').press("Enter");
  await backpackTrials(context);
};
module.exports.backpackTrials = backpackTrials;
