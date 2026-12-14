# QA checklist

## Accounts

- Register a new account.
- Log out.
- Log back in.
- Confirm another account cannot see the first account's books.

## Import

- Import a digital-text PDF.
- Import a scanned PDF.
- Import a CBZ.
- Import multiple images as one comic.
- Confirm unsupported EPUB and CBR files are rejected.
- Confirm failed imports show an error message.

## Reader

- Open a book.
- Navigate next and previous.
- Use Go to Page for page 1, a middle page and the last page.
- Try invalid page input: empty, text, negative, too high.
- Add a bookmark.
- Open a bookmark and confirm the exact destination.
- Reload the browser and confirm the same position restores.
- Switch to focus mode and back.
- Change type size and confirm it persists.

## Comic reader

- Confirm full pages keep original aspect ratio.
- Confirm continuous mode has no application-added page gaps.
- Confirm panel mode shows detected panels when available.
- Confirm panel text appears beside panels where OCR succeeds.
- Switch LTR and RTL reading order.
- Reprocess one page and confirm the previous full-page artwork remains available.

## Search

- Search a title.
- Search extracted PDF text.
- Search comic OCR text.
- Open a search result and confirm it lands on the correct page.

## Storage

- Check usage after import.
- Delete a book.
- Confirm assets and database records are cleaned by the worker.
- Confirm deleting a collection does not delete books.

## UI

- Test desktop width.
- Test tablet width.
- Test mobile width at 360px.
- Test light theme.
- Test dark theme.
- Test every visible button.
- Check browser console and worker logs.

## Comic gutter preservation

- Import a comic page with a clear white speech bubble and visible white gutters.
- Confirm the page margins/gutters are darkened in full-page and continuous reading modes.
- Confirm the speech bubble interior and lettering remain white and unchanged.
- Switch to panel mode and confirm panel crops still show their original artwork.
- Confirm the saved page asset is still the original uploaded/rendered image; gutter processing is display-only.
- Check a page with no clear outer gutter: processing should safely leave the source image visible rather than hiding it.

## Reader themes and typography

- Choose each Light, Night, Black, Charcoal, Navy and Warm theme.
- Save, reload and confirm the selected theme persists for the signed-in user.
- Change font, weight, spacing, side margins, paragraph spacing and style toggles.
- Confirm the reader preview updates and saved settings are restored after reload.
- Confirm older user preferences still load with sensible defaults for new controls.
