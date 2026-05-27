import { Controller, Post, Get, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';

import { PostsService } from './posts.service';
import { CreatePostDto, GetFeedDto, CreateCommentDto } from './dto';
import { CurrentUser, JwtPayload } from '../common/decorators';

@ApiTags('Posts')
@ApiBearerAuth()
@Controller('posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a post' })
  async createPost(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePostDto,
  ) {
    return this.postsService.createPost(user.sub, dto);
  }

  @Get('feed')
  @ApiOperation({ summary: 'Get social feed' })
  async getFeed(@CurrentUser() user: JwtPayload, @Query() dto: GetFeedDto) {
    return this.postsService.getFeed(user.sub, dto);
  }

  @Post(':id/like')
  @ApiOperation({ summary: 'Toggle like on a post' })
  async toggleLike(
    @CurrentUser() user: JwtPayload,
    @Param('id') postId: string,
  ) {
    return this.postsService.toggleLike(user.sub, postId);
  }

  @Post(':id/comment')
  @ApiOperation({ summary: 'Create a comment on a post' })
  async addComment(
    @CurrentUser() user: JwtPayload,
    @Param('id') postId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.postsService.addComment(user.sub, postId, dto);
  }
}
