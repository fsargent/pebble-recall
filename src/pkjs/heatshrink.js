// Encoder from heatshrink-compression-ts 1.0.1, with indexed match search.
// See resources/LICENSE_HEATSHRINK and MAINTAINERS.md.
var HS_MIN_WINDOW_BITS = 4;
var HS_MAX_WINDOW_BITS = 15;

var HS_LITERAL_MARKER = 0x01;
var HS_BACKREF_MARKER = 0x00;
var HS_NOBITS = -1;

/**
 * Heatshrink encoder implementation for heatshrink-ts
 *
 * Produces the same bitstream format that HeatshrinkDecoder reads.
 */
var BitWriter = /** @class */ (function () {
    function BitWriter(initialSize) {
        if (initialSize === void 0) { initialSize = 256; }
        this.pos = 0;
        this.currentByte = 0;
        this.bitIndex = 1 << 7; // MSB-first
        this.buffer = new Uint8Array(initialSize);
    }
    BitWriter.prototype.writeBits = function (value, count) {
        if (count <= 0)
            return;
        // Write from MSB to LSB of the 'count' bits
        for (var i = count - 1; i >= 0; --i) {
            var bit = (value >> i) & 1;
            if (bit) {
                this.currentByte |= this.bitIndex;
            }
            this.bitIndex >>= 1;
            if (this.bitIndex === 0) {
                this.ensure(1);
                this.buffer[this.pos++] = this.currentByte & 0xff;
                this.currentByte = 0;
                this.bitIndex = 1 << 7;
            }
        }
    };
    BitWriter.prototype.writeByte = function (b) {
        this.writeBits(b & 0xff, 8);
    };
    BitWriter.prototype.flush = function () {
        // if there are remaining bits in currentByte, flush them (pad with zeros)
        if (this.bitIndex !== (1 << 7)) {
            this.ensure(1);
            this.buffer[this.pos++] = this.currentByte & 0xff;
            this.currentByte = 0;
            this.bitIndex = 1 << 7;
        }
        return this.buffer.subarray(0, this.pos);
    };
    BitWriter.prototype.ensure = function (needed) {
        if (this.pos + needed <= this.buffer.length) {
            return;
        }
        var newSize = Math.max(this.buffer.length * 2, this.pos + needed);
        var nb = new Uint8Array(newSize);
        nb.set(this.buffer.subarray(0, this.pos));
        this.buffer = nb;
    };
    return BitWriter;
}());
var HeatshrinkEncoder = /** @class */ (function () {
    function HeatshrinkEncoder(windowBits, lookaheadBits) {
        if (lookaheadBits >= windowBits) {
            throw new Error("Invalid lookahead must be smaller than window bits");
        }
        if (lookaheadBits <= 0 || windowBits <= 0) {
            throw new Error("windowBits and lookaheadBits must be > 0");
        }
        if (windowBits < HS_MIN_WINDOW_BITS || windowBits > HS_MAX_WINDOW_BITS) {
            throw new Error("windowBits must be in [" + HS_MIN_WINDOW_BITS + ", " + HS_MAX_WINDOW_BITS + "]");
        }
        this.windowBits = windowBits;
        this.lookaheadBits = lookaheadBits;
        this.windowSize = 1 << this.windowBits;
        this.lookaheadSize = 1 << this.lookaheadBits;
    }
    /**
     * Compress input and return compressed Uint8Array in heatshrink bitstream format.
     */
    HeatshrinkEncoder.prototype.compress = function (rawInput) {
        var input = rawInput instanceof ArrayBuffer ? new Uint8Array(rawInput) : rawInput;
        var writer = new BitWriter(Math.max(256, input.length >> 1));
        var inputLen = input.length;
        // Only inspect matches with the same first byte, newest first.
        // Positions are stored plus one so zero marks the end of a chain.
        var last = new Uint16Array(256), prev = new Uint16Array(inputLen);
        for (var j = 0; j < inputLen; j++) {
            prev[j] = last[input[j]];
            last[input[j]] = j + 1;
        }
        var pos = 0;
        while (pos < inputLen) {
            // search window for longest match
            var windowStart = Math.max(0, pos - this.windowSize);
            var maxMatch = Math.min(this.lookaheadSize, inputLen - pos);
            var bestLen = 0;
            var bestOffset = 0;
            for (var i = prev[pos] - 1; i >= windowStart; i = prev[i] - 1) {
                if (input[i] !== input[pos])
                    continue;
                var len = 1;
                while (len < maxMatch && input[i + len] === input[pos + len]) {
                    ++len;
                }
                if (len > bestLen) {
                    bestLen = len;
                    bestOffset = pos - i; // offset > 0
                    if (bestLen === maxMatch)
                        break;
                }
            }
            // Choose threshold for backref. Use backref when length >= 2 (saves bits normally).
            if (bestLen >= 2) {
                // Emit backref tag (0)
                writer.writeBits(HS_BACKREF_MARKER, 1);
                // Decoder expects encoded index = offset - 1, encoded across windowBits bits but split
                var encodedIndex = bestOffset - 1;
                if (this.windowBits > 8) {
                    var msbCount = this.windowBits - 8;
                    var msb = encodedIndex >>> 8;
                    writer.writeBits(msb, msbCount);
                    var lsb = encodedIndex & 0xff;
                    writer.writeBits(lsb, 8);
                }
                else {
                    writer.writeBits(encodedIndex, this.windowBits);
                }
                // write count: decoder expects encoded count = length - 1 across lookaheadBits
                var encodedCount = bestLen - 1;
                if (this.lookaheadBits > 8) {
                    var msbCount = this.lookaheadBits - 8;
                    var msb = encodedCount >>> 8;
                    writer.writeBits(msb, msbCount);
                    var lsb = encodedCount & 0xff;
                    writer.writeBits(lsb, 8);
                }
                else {
                    writer.writeBits(encodedCount, this.lookaheadBits);
                }
                pos += bestLen;
            }
            else {
                // Emit literal: tag 1 then 8-bit literal
                writer.writeBits(HS_LITERAL_MARKER, 1);
                writer.writeByte(input[pos]);
                pos += 1;
            }
        }
        return writer.flush();
    };
    return HeatshrinkEncoder;
}());
module.exports = new HeatshrinkEncoder(10, 5);
