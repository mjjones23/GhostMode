# Batch 11 — iPhone QA checklist

Staging build only. Do not use this list against the live App Store app.

Install the **next** staging build after it is approved. The build already on the phone (`8206bd7a`) does not include these fixes.

## Cloud account

- [ ] Create a new account. It should be a cloud account, not a device-only account.
- [ ] Log out, close the app, reopen, and log in with the same password.
- [ ] Request a password reset. The alert should say to check email, not “Cloud reset unavailable.”
- [ ] Open the reset link, set a new password, and log in with that password.
- [ ] Existing device account: log in once with the current password. Progress (journal, streak, moods) should still be there after the cloud link.
- [ ] A wrong password should not open the app.

## AI Coach (mock, not live OpenAI)

- [ ] The coach shows “Mock replies (not live OpenAI).”
- [ ] A normal message gets a reply. History is still there after leaving the screen.
- [ ] Crisis wording returns the safety reply and does not spend the allowance.
- [ ] Free account shows 10 messages per window and the remaining count drops.
- [ ] The 11th message is refused and shows a restore time. Sending again does not sneak through.
- [ ] After the window, the allowance returns without reinstalling.

## Recovery tools

- [ ] Daily plan, mood check-in, journal, weekly report, and streak still save after a restart.
- [ ] Streak can display past 90 days.
- [ ] 30, 60, and 90 day challenges can be started from Achievements.
- [ ] A coaching personality can be selected.
- [ ] Music hub opens and a relaxation or motivational track plays.
- [ ] Voice coaching opens. Treat a missing live voice reply as expected while OpenAI is off.

## Pro preview

- [ ] Paywall shows Free vs Pro, monthly, and yearly.
- [ ] It says preview / no charge.
- [ ] Choosing a plan does not charge and does not unlock production Pro.
- [ ] Restore says purchases are not activated.

## Leave production alone

- [ ] The App Store app still opens separately as Ghost Mode, not Ghost Mode Staging.
