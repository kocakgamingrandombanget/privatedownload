# Heraclaus Studio — Native Form Copy & Paste

## Behaviour

- No custom Copy, Paste, or Copy Form buttons are added to forms.
- Standard browser and operating-system clipboard behaviour is used throughout the website.
- Text fields, textareas, editable rich-text areas, and readable form content can be selected and copied normally.
- Users can use Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+A on Windows/Linux, or Cmd+C, Cmd+X, Cmd+V, Cmd+A on macOS.
- Right-click context-menu Copy/Paste remains available where supported by the browser.
- Form content selection is explicitly enabled even on pages whose general page styling disables text selection.
- Existing unrelated copy features (for example, copying a server address or a license key) are preserved.

## Security and compatibility

- No clipboard-reading or clipboard-writing JavaScript is installed for forms.
- Password, API-key, token, file-upload, and other sensitive controls keep their normal native browser behaviour; they are not automatically exposed to a custom clipboard handler.
- Select/dropdown controls remain native controls; normal keyboard navigation and browser behaviour apply.
- No Supabase schema, SQL migration, Edge Function deployment, or API secret change is required.

## Deployment

Publish the updated website files from this package. There are no new JavaScript or CSS assets to deploy for clipboard support.
