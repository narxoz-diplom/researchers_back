import {
  BadGatewayException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AdminUpdateUserDto } from './dto/admin-update-user.dto';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { VerifyEmailBodyDto } from './dto/verify-email-body.dto';
import {
  PagedUsersDto,
  UserResponseDto,
  VerifyEmailResponseDto,
} from './dto/user-response.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current user profile' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  getMe(@CurrentUser() user: JwtPayloadUser): Promise<UserResponseDto> {
    return this.usersService.getMe(user.id);
  }

  @Patch('me')
  @ApiOperation({
    summary: 'Update current user profile',
    description:
      'Avatar URL is stored after the client uploads to Cloudinary via signed upload.',
  })
  @ApiResponse({ status: 200, type: UserResponseDto })
  updateMe(
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserResponseDto> {
    return this.usersService.updateMe(user.id, dto);
  }

  @Patch('me/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Change current user password',
    description:
      'JWT claims (including role) are updated only after a new login.',
  })
  @ApiResponse({ status: 204 })
  changePassword(
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    return this.usersService.changePassword(user.id, dto);
  }

  @Roles(Role.ADMIN)
  @Get()
  @ApiOperation({ summary: 'List users (admin)' })
  @ApiResponse({ status: 200, type: PagedUsersDto })
  list(@Query() query: ListUsersQueryDto): Promise<PagedUsersDto> {
    return this.usersService.listUsers(query);
  }

  @Roles(Role.ADMIN)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a user with any role, including ADMIN (admin)',
    description:
      'The account is created verified; the password is emailed to the user. Authors created this way are approved at once.',
  })
  @ApiResponse({ status: 201, type: UserResponseDto })
  @ApiResponse({ status: 409, description: 'EMAIL_TAKEN' })
  createUser(@Body() dto: CreateUserDto): Promise<UserResponseDto> {
    return this.usersService.createByAdmin(dto);
  }

  @Roles(Role.ADMIN)
  @Get(':id')
  @ApiOperation({ summary: 'Get user by id (admin)' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  getById(@Param('id') id: string): Promise<UserResponseDto> {
    return this.usersService.getById(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Update user profile (admin)' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  updateUser(
    @Param('id') id: string,
    @Body() dto: AdminUpdateUserDto,
  ): Promise<UserResponseDto> {
    return this.usersService.updateUserByAdmin(id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reset user password (admin)',
    description:
      'Sets a new password and sends an email notification to the user.',
  })
  @ApiResponse({ status: 204 })
  resetPassword(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto,
  ): Promise<void> {
    return this.usersService.resetPasswordByAdmin(id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/verify-email')
  @ApiOperation({
    summary: 'Confirm the user registration (admin)',
    description:
      'Marks the account as confirmed and sends the approval letter from the editable template (sendMail=false skips the letter). A refused mail never undoes the confirmation: the response carries approvalMailSent/approvalMailError.',
  })
  @ApiResponse({ status: 200, type: VerifyEmailResponseDto })
  verifyEmail(
    @Param('id') id: string,
    @Body() dto: VerifyEmailBodyDto,
  ): Promise<VerifyEmailResponseDto> {
    return this.usersService.verifyEmailByAdmin(id, dto.sendMail ?? true);
  }

  @Roles(Role.ADMIN)
  @Post(':id/approval-mail')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Resend the registration-approval letter (admin)',
    description:
      'For confirmed accounts whose letter was lost. 502 MAIL_DELIVERY_FAILED with the SMTP error text when the server refuses the mail.',
  })
  @ApiResponse({ status: 200, description: '{ sent: true, to }' })
  async resendApprovalMail(
    @Param('id') id: string,
  ): Promise<{ sent: true; to: string }> {
    try {
      const { to } = await this.usersService.resendApprovalMail(id);
      return { sent: true, to };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: 'MAIL_DELIVERY_FAILED',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  @Roles(Role.ADMIN)
  @Patch(':id/role')
  @ApiOperation({
    summary: 'Change user role (admin)',
    description:
      'Role changes take effect in the JWT only after the user logs in again.',
  })
  @ApiResponse({ status: 200, type: UserResponseDto })
  changeRole(
    @Param('id') id: string,
    @Body() dto: ChangeRoleDto,
  ): Promise<UserResponseDto> {
    return this.usersService.changeRole(id, dto);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete user (admin)' })
  @ApiResponse({ status: 204 })
  deleteUser(@Param('id') id: string): Promise<void> {
    return this.usersService.deleteUser(id);
  }
}
