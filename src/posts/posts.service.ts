import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreatePostDto, GetFeedDto, CreateCommentDto } from './dto';

@Injectable()
export class PostsService {
  constructor(private readonly prisma: PrismaService) {}

  async createPost(userId: string, dto: CreatePostDto) {
    const content = dto.content?.trim() ?? '';
    const mediaUrls = this._normalizeMediaUrls(dto.mediaUrls);

    if (!content && mediaUrls.length === 0) {
      throw new BadRequestException('Post must contain text or media');
    }

    const created = await this.prisma.post.create({
      data: {
        authorId: userId,
        content: content || null,
        media: {
          create: mediaUrls.map((url) => ({ url })),
        },
      },
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            city: true,
            skillLevel: true,
            availabilityStatus: true,
          },
        },
        media: {
          select: {
            id: true,
            url: true,
            type: true,
          },
        },
        likes: true,
      },
    });

    return this._serializeFeedPost(created, false, false, 0, 0);
  }

  async getFeed(userId: string, dto: GetFeedDto) {
    const { page = 1, limit = 12 } = dto;
    const skip = (page - 1) * limit;

    const [rawPosts, total] = await Promise.all([
      this.prisma.post.findMany({
        where: { isDeleted: false },
        include: {
          author: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatarUrl: true,
              city: true,
              skillLevel: true,
              availabilityStatus: true,
            },
          },
          media: {
            select: {
              id: true,
              url: true,
              type: true,
            },
            orderBy: { createdAt: 'asc' },
          },
          comments: {
            select: {
              id: true,
              text: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  avatarUrl: true,
                  city: true,
                  skillLevel: true,
                  availabilityStatus: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
          likes: {
            where: { userId },
            select: { id: true },
          },
          _count: {
            select: {
              likes: true,
              comments: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.post.count({ where: { isDeleted: false } }),
    ]);

    const authorIds = [...new Set(rawPosts.map((post) => post.authorId))];
    const followRows = authorIds.length
      ? await this.prisma.userFollow.findMany({
          where: {
            followerId: userId,
            followingId: { in: authorIds },
          },
          select: { followingId: true },
        })
      : [];

    const follows = new Set(followRows.map((row) => row.followingId));
    const totalPages = Math.ceil(total / limit);

    return {
      data: rawPosts.map((post) =>
        this._serializeFeedPost(
          post,
          post.likes.length > 0,
          follows.has(post.authorId),
          post._count.likes,
          post._count.comments,
        ),
      ),
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  async toggleLike(userId: string, postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, isDeleted: true },
    });
    if (!post || post.isDeleted) {
      throw new NotFoundException('Post not found');
    }

    const existing = await this.prisma.postLike.findFirst({
      where: {
        postId,
        userId,
      },
      select: { id: true },
    });

    if (existing) {
      await this.prisma.postLike.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.postLike.create({
        data: {
          postId,
          userId,
        },
      });
    }

    const likesCount = await this.prisma.postLike.count({
      where: { postId },
    });

    return {
      isLiked: !existing,
      likesCount,
      postId,
    };
  }

  async addComment(userId: string, postId: string, dto: CreateCommentDto) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, isDeleted: true },
    });
    if (!post || post.isDeleted) {
      throw new NotFoundException('Post not found');
    }

    const text = dto.text?.trim() ?? '';
    if (!text) {
      throw new BadRequestException('Comment text is required');
    }

    const created = await this.prisma.postComment.create({
      data: {
        postId,
        userId,
        text,
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            city: true,
            skillLevel: true,
            availabilityStatus: true,
          },
        },
      },
    });

    const commentsCount = await this.prisma.postComment.count({
      where: { postId },
    });

    return {
      comment: {
        id: created.id,
        postId: created.postId,
        text: created.text,
        createdAt: created.createdAt.toISOString(),
        author: this._serializePostAuthor(created.user),
      },
      commentsCount,
    };
  }

  private _serializeFeedPost(post: any, isLikedByMe: boolean, isFollowingAuthor: boolean, likesCount: number, commentsCount: number) {
    return {
      id: post.id,
      content: post.content,
      media: (post.media || []).map((item: any) => ({
        id: item.id,
        url: item.url,
        type: item.type || 'image',
      })),
      author: this._serializePostAuthor(post.author),
      likesCount,
      commentsCount,
      isLikedByMe,
      isFollowingAuthor,
      latestComments: [],
      comments: (post.comments || []).map((comment: any) => ({
        id: comment.id,
        postId: comment.postId,
        text: comment.text,
        createdAt: comment.createdAt.toISOString(),
        author: this._serializePostAuthor(comment.user),
      })),
      createdAt: post.createdAt.toISOString(),
    };
  }

  private _serializePostAuthor(user: any) {
    const firstName = user?.firstName ?? '';
    const lastName = user?.lastName ?? '';

    return {
      id: user?.id ?? '',
      name: user?.name ?? `${firstName} ${lastName}`.trim(),
      firstName: user?.firstName,
      lastName: user?.lastName,
      avatarUrl: user?.avatarUrl,
      city: user?.city,
      skillLevel: user?.skillLevel,
      availabilityStatus: user?.availabilityStatus,
    };
  }

  private _normalizeMediaUrls(mediaUrls?: string[]) {
    if (!Array.isArray(mediaUrls) || mediaUrls.length === 0) {
      return [];
    }

    const trimmed = mediaUrls
      .map((url) => (url || '').trim())
      .filter((url) => url.length > 0);

    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const url of trimmed) {
      if (!seen.has(url)) {
        seen.add(url);
        deduped.push(url);
      }
      if (deduped.length >= 3) {
        break;
      }
    }

    return deduped;
  }
}
