import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ImageDto } from './dto/image.dto.js';
import { ImageRecord } from './image-record.interface.js';
import { ImageStoreService } from './image-store.service.js';
import { OssService } from './oss.service.js';

const DEFAULT_DASHSCOPE_BASE_URL = 'https://dashscope.aliyuncs.com/api/v1';
const WAN_GENERATION_PATH = '/services/aigc/multimodal-generation/generation';
const WAN_REQUEST_TIMEOUT_MS = 120_000;

interface WanImageOptions {
  size?: string;
  promptExtend: boolean;
  watermark: boolean;
}

type WanContentPart = { text?: string; image?: string };

type WanCallParameters = {
  prompt_extend: boolean;
  watermark: boolean;
  size: string;
  enable_interleave?: boolean;
};

interface WanResponseContentPart {
  image?: string;
  text?: string;
  type?: string;
}

interface WanResponse {
  request_id?: string;
  code?: string;
  message?: string;
  output?: {
    choices?: Array<{
      message?: {
        content?: WanResponseContentPart[];
      };
    }>;
  };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly apiKey: string;
  private readonly wanEndpoint: string;

  constructor(
    private readonly config: ConfigService,
    private readonly ossService: OssService,
    private readonly imageStore: ImageStoreService,
  ) {
    this.apiKey = this.config.getOrThrow<string>('OPENAI_API_KEY');
    const baseUrl = (
      this.config.get<string>('DASHSCOPE_BASE_URL')?.trim() ||
      DEFAULT_DASHSCOPE_BASE_URL
    ).replace(/\/+$/, '');
    this.wanEndpoint = `${baseUrl}${WAN_GENERATION_PATH}`;
  }

  async createImage(dto: ImageDto): Promise<ImageRecord> {
    const options: WanImageOptions = {
      size: dto.size,
      promptExtend: dto.promptExtend ?? true,
      watermark: dto.watermark ?? false,
    };
    const inputImageUrl = dto.imageUrl;
    const resultUrl = inputImageUrl
      ? await this.generateByEdit(
        [
          { text: dto.prompt },
          { image: this.ossService.resolveReadableUrl(inputImageUrl) },
        ],
        options,
      )
      : await this.generateByText([{ text: dto.prompt }], options);

    const url = await this.ossService.uploadFromUrl(resultUrl);

    return this.imageStore.add({
      prompt: dto.prompt,
      url,
      inputImageUrl,
      mode: inputImageUrl ? 'edit' : 'text',
      size: options.size ?? (inputImageUrl ? '1K' : '1280*1280'),
    });
  }

  listImages(): ImageRecord[] {
    return this.imageStore.list();
  }

  deleteImage(id: string): void {
    this.imageStore.remove(id);
  }

  getUploadSignature(ext?: string) {
    return this.ossService.createUploadPolicy(ext);
  }

  private async generateByEdit(
    content: WanContentPart[],
    options: WanImageOptions,
  ): Promise<string> {
    const result = await this.wanCall({
      model: 'wan2.6-image',
      content,
      parameters: {
        prompt_extend: options.promptExtend,
        watermark: options.watermark,
        enable_interleave: false,
        size: options.size ?? '1K',
      },
    });

    const resultUrl = this.extractImageUrl(result);
    if (!resultUrl) {
      throw new BadRequestException(
        `No image URL in DashScope response: ${JSON.stringify(result)}`,
      );
    }

    return resultUrl;
  }

  private async generateByText(
    content: WanContentPart[],
    options: WanImageOptions,
  ): Promise<string> {
    const startedAt = Date.now();
    this.logger.log('text-to-image started (wan2.6-t2i sync)');

    const result = await this.wanCall({
      model: 'wan2.6-t2i',
      content,
      parameters: {
        prompt_extend: options.promptExtend,
        watermark: options.watermark,
        size: options.size ?? '1280*1280',
      },
    });

    const resultUrl = this.extractImageUrl(result);
    if (!resultUrl) {
      throw new BadRequestException(
        `No image URL in DashScope response: ${JSON.stringify(result)}`,
      );
    }

    this.logger.log(
      `text-to-image finished in ${Date.now() - startedAt}ms`,
    );

    return resultUrl;
  }

  private extractImageUrl(result: WanResponse): string | undefined {
    const content = result.output?.choices?.[0]?.message?.content;
    if (!Array.isArray(content)) {
      return undefined;
    }

    for (const item of content) {
      if (typeof item.image === 'string' && item.image) {
        return item.image;
      }
    }

    return undefined;
  }

  private async wanCall(options: {
    model: string;
    content: WanContentPart[];
    parameters: WanCallParameters;
  }): Promise<WanResponse> {
    const content = options.content.map((part) =>
      part.image ? { image: part.image } : { text: part.text ?? '' },
    );

    let response: Response;
    try {
      response = await fetch(this.wanEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: options.model,
          input: { messages: [{ role: 'user', content }] },
          parameters: {
            result_format: 'message',
            n: 1,
            stream: false,
            ...options.parameters,
          },
        }),
        signal: AbortSignal.timeout(WAN_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw this.toWanRequestError(error, options.model);
    }

    let rawText: string;
    try {
      rawText = await response.text();
    } catch (error) {
      throw this.toWanRequestError(error, options.model);
    }

    let payload: WanResponse;
    try {
      payload = JSON.parse(rawText) as WanResponse;
    } catch {
      this.logger.error(
        `DashScope ${options.model} returned non-JSON response (HTTP ${response.status}): ${rawText.slice(0, 500)}`,
      );
      throw new BadRequestException(
        `DashScope request failed: HTTP ${response.status}`,
      );
    }

    if (!response.ok || payload.code) {
      const reason = payload.message ?? `HTTP ${response.status}`;
      this.logger.error(
        `DashScope ${options.model} failed: HTTP ${response.status}${
          payload.code ? ` (${payload.code})` : ''
        } - ${reason}${
          payload.request_id ? ` [request_id=${payload.request_id}]` : ''
        }`,
      );
      throw new BadRequestException(reason);
    }

    return payload;
  }

  private toWanRequestError(
    error: unknown,
    model: string,
  ): BadRequestException {
    const isTimeout =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    const message = isTimeout
      ? `DashScope ${model} request timed out after ${WAN_REQUEST_TIMEOUT_MS}ms`
      : `DashScope request failed: ${error instanceof Error ? error.message : String(error)}`;

    this.logger.error(message);

    return new BadRequestException(message);
  }
}
