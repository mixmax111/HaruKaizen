import { Controller, Get, UseGuards } from '@nestjs/common';
import { UserRole } from '@harukaizen/shared';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { AdminService } from './admin.service.js';

@Controller('admin')
@UseGuards(RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('system')
  getSystemDiagnostics() {
    return this.adminService.getSystemDiagnostics();
  }
}
