// Minimal host for the PyPatchMatch 2.2.0 C ABI. One frame per process.
// stdin: uint32 LE width and height, then interleaved RGB and coverage flags.
// stdout: packed RGB. Codes 2, 3, 4 are malformed input, bad region and native error.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

typedef struct {
    void *data;
    int width, height, channels, dtype;
} Mat;

extern void PM_set_verbose(int enabled);
extern void PM_set_random_seed(unsigned int seed);
extern Mat PM_inpaint(Mat image, Mat holes, int radius);
extern Mat PM_inpaint2(Mat image, Mat holes, Mat exclude, int radius);
extern void PM_free_pymat(Mat result);

static int repair(int w, int h, uint8_t *frame, uint8_t *flags) {
    const int count = w * h;
    uint8_t *mask = flags, *exclude = flags + count;
    int holes = 0, sources = 0;
    for (int i = 0; i < count; ++i) {
        const uint8_t flag = frame[i * 4 + 3];
        // Compact in place. The RGB destination never overtakes the read index.
        for (int c = 0; c < 3; ++c) frame[i * 3 + c] = frame[i * 4 + c];
        if (flag == 0) ++sources;
        else if (flag == 255) { mask[i] = 255; ++holes; }
        else exclude[i] = 255; // transparent pixels cannot supply texture
    }
    if (!holes || sources < 100 || holes * 100 > (holes + sources) * 85) return 3;

    const Mat image = {frame, w, h, 3, 0};
    const Mat selection = {mask, w, h, 1, 0};
    const Mat excluded = {exclude, w, h, 1, 0};
    const int radius = (w < 96 || h < 96) ? 5 : 9;
    PM_set_verbose(0);
    PM_set_random_seed(42);
    Mat result = (sources + holes == count)
        ? PM_inpaint(image, selection, radius)
        : PM_inpaint2(image, selection, excluded, radius);
    if (!result.data) return 4;
    int ok = result.width == w && result.height == h && result.channels == 3 &&
             result.dtype == 0 && fwrite(result.data, 3, count, stdout) == (size_t)count;
    PM_free_pymat(result);
    return ok ? 0 : 4;
}

int main(void) {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    uint32_t dims[2];
    if (fread(dims, sizeof(uint32_t), 2, stdin) != 2) return 2;
    const uint32_t w = dims[0], h = dims[1];
    if (w < 32 || h < 32 || w > 16384 || h > 16384 || w * h > 9437184) return 2;
    const size_t count = w * h;
    uint8_t *frame = malloc(count * 4);
    uint8_t *flags = calloc(count, 2);
    int status = 4;
    if (frame && flags)
        status = fread(frame, 4, count, stdin) == count ? repair(w, h, frame, flags) : 2;
    free(flags);
    free(frame);
    return status;
}
