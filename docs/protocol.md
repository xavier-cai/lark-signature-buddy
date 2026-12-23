# LSB1 / LSB2 configuration protocol

Lark Signature Buddy uses a compact text token to carry a complete slicing
recipe separately from the original image. `LSB1:` keeps the existing behavior
and wire bytes. Enabling color restoration selects `LSB2:`, using the same
payload layout with version byte 2. This prevents old bots from silently
ignoring the selected mode.

There is no compatibility fallback. Tokens with the former `IB` marker, unknown
versions, unknown fields, invalid flags, malformed Base64URL, or an invalid
CRC32 are rejected.

## Payload

The binary payload is 41 bytes and records:

- source width, height, animation flag, and frame count;
- grid columns and rows;
- normalized crop rectangle;
- plain or precut mode;
- normalized visual gap ratio;
- luminance-to-alpha mapping flag and a 0.0–3.0 gamma value (0.1 steps);
- legacy square output size (retained for V1 wire compatibility) and
  PNG/APNG output type; generated tiles preserve aspect ratio and are reduced
  to at most 32 px on their longest edge;
- normalized source-content rectangle (fixed to the whole original image);
- CRC32 over the preceding bytes.

Normalized values use unsigned 16-bit quantization. The final token is URL-safe
Base64 without padding and must not exceed 64 ASCII characters.

## Split input

The browser copies the `LSB1:` or `LSB2:` configuration string. The user sends that string
and the unmodified original image to the bot, either together or as two messages
in either order. The bot stores the partial request per chat, sender, and thread,
acknowledges every input, and starts processing once both parts are present.

The content rectangle must be `x=0, y=0, width=1, height=1`. The bot validates
the original image dimensions and frame count against the configuration, then
emits PNG tiles for static input or APNG tiles for animated input.

`LSB2` replaces the luminance/gamma mapping with a per-pixel inverse of the
desktop tint on white. Colors outside that display range are approximated.
The uploaded tile preserves RGB and alpha; the mobile renderer still applies
its fixed tint to alpha only.

Resource limits are enforced by shared core code:

- no artificial encoded-file byte limit before decoding;
- 8,192 px maximum image edge;
- 32 MP maximum static image;
- 65,535 animation frames (the protocol field capacity);
- animated sources are decoded one frame at a time and do not have a total
  pixel-work limit;
- 65 output tiles (up to 13 columns × 5 rows);
- 32 px maximum output-tile edge before the final PNG/APNG upload; long
  animations are reduced further against an 8 MiB worst-case raw RGBA budget
  so the encoded artifact stays below Lark's 10 MiB per-image limit;

Any protocol change must update the marker/version, this document, and
round-trip plus rejection tests in the same pull request.
