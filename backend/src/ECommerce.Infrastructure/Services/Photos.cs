using Amazon.S3;
using Amazon.S3.Model;
using SkiaSharp;

namespace ECommerce.Infrastructure.Services;

/// <summary>Where uploaded photos live.</summary>
public interface IPhotoStore
{
    Task SaveAsync(string name, byte[] content, string contentType, CancellationToken ct);
    /// <summary>Address of a stored photo, as saved with the product.</summary>
    string UrlOf(string name);
}

/// <summary>On the API's own disk. Fine for one server with a disk that is kept and backed up.</summary>
public sealed class LocalPhotoStore(string folder) : IPhotoStore
{
    public Task SaveAsync(string name, byte[] content, string contentType, CancellationToken ct) { Directory.CreateDirectory(folder); return File.WriteAllBytesAsync(Path.Combine(folder, name), content, ct); }
    public string UrlOf(string name) => $"/uploads/{name}";
}

/// <summary>In a bucket at Amazon S3 or any service that speaks the same language, such as Cloudflare R2, DigitalOcean Spaces or MinIO.</summary>
public sealed class S3PhotoStore(IAmazonS3 s3, string bucket, string publicUrl) : IPhotoStore
{
    public Task SaveAsync(string name, byte[] content, string contentType, CancellationToken ct)
    {
        // Not every such service knows Amazon's newer signing of streamed uploads.
        var put = new PutObjectRequest { BucketName = bucket, Key = "uploads/" + name, InputStream = new MemoryStream(content), ContentType = contentType, DisablePayloadSigning = s3.Config.ServiceURL?.StartsWith("https") == true };
        put.Headers.CacheControl = "public, max-age=31536000, immutable";
        return s3.PutObjectAsync(put, ct);
    }
    public string UrlOf(string name) => $"{publicUrl.TrimEnd('/')}/uploads/{name}";
}

public sealed class PhotoService(IPhotoStore store)
{
    public const long MaxBytes = 12 * 1024 * 1024;
    /// <summary>The storefront knows these widths too: it swaps "-w1600" in the address for a smaller one.</summary>
    public static readonly int[] Widths = [400, 800, 1600];
    private const int MaxPixels = 60_000_000;

    /// <summary>Saves a photo in several sizes as WebP and returns the address of the largest.</summary>
    public async Task<string> SaveAsync(byte[] content, CancellationToken ct)
    {
        var id = Guid.NewGuid().ToString("N");
        using var data = SKData.CreateCopy(content);
        using var codec = SKCodec.Create(data) ?? throw new InvalidOperationException("Upload a JPG, PNG, WEBP or GIF image.");
        // Moving pictures would lose their movement, so they stay as they are.
        if (codec.EncodedFormat == SKEncodedImageFormat.Gif) { await store.SaveAsync(id + ".gif", content, "image/gif", ct); return store.UrlOf(id + ".gif"); }
        if (codec.EncodedFormat is not (SKEncodedImageFormat.Jpeg or SKEncodedImageFormat.Png or SKEncodedImageFormat.Webp)) throw new InvalidOperationException("Upload a JPG, PNG, WEBP or GIF image.");
        // A small file can unpack to an enormous picture.
        if ((long)codec.Info.Width * codec.Info.Height > MaxPixels) throw new InvalidOperationException("That photo has too many pixels. Make it smaller than 60 megapixels.");
        using var raw = SKBitmap.Decode(codec) ?? throw new InvalidOperationException("That photo could not be read. It may be damaged.");
        using var photo = Upright(raw, codec.EncodedOrigin);
        foreach (var width in Widths)
        {
            var w = Math.Min(width, photo.Width); var h = Math.Max(1, (int)Math.Round((double)photo.Height * w / photo.Width));
            using var sized = w == photo.Width ? photo.Copy() : photo.Resize(new SKImageInfo(w, h), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
            using var image = SKImage.FromBitmap(sized); using var webp = image.Encode(SKEncodedImageFormat.Webp, 82);
            await store.SaveAsync($"{id}-w{width}.webp", webp.ToArray(), "image/webp", ct);
        }
        return store.UrlOf($"{id}-w1600.webp");
    }

    /// <summary>Phones save photos sideways with a note on how to turn them. That note is lost in the new file, so turn the photo itself.</summary>
    private static SKBitmap Upright(SKBitmap b, SKEncodedOrigin origin)
    {
        if (origin == SKEncodedOrigin.TopLeft) return b.Copy();
        var swap = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        float w = b.Width, h = b.Height;
        var m = origin switch
        {
            SKEncodedOrigin.TopRight => new SKMatrix(-1, 0, w, 0, 1, 0, 0, 0, 1),
            SKEncodedOrigin.BottomRight => new SKMatrix(-1, 0, w, 0, -1, h, 0, 0, 1),
            SKEncodedOrigin.BottomLeft => new SKMatrix(1, 0, 0, 0, -1, h, 0, 0, 1),
            SKEncodedOrigin.LeftTop => new SKMatrix(0, 1, 0, 1, 0, 0, 0, 0, 1),
            SKEncodedOrigin.RightTop => new SKMatrix(0, -1, h, 1, 0, 0, 0, 0, 1),
            SKEncodedOrigin.RightBottom => new SKMatrix(0, -1, h, -1, 0, w, 0, 0, 1),
            _ => new SKMatrix(0, 1, 0, -1, 0, w, 0, 0, 1)
        };
        var turned = new SKBitmap(swap ? b.Height : b.Width, swap ? b.Width : b.Height);
        using var canvas = new SKCanvas(turned);
        canvas.Clear(SKColors.Transparent); canvas.SetMatrix(m); canvas.DrawBitmap(b, 0, 0);
        return turned;
    }
}
