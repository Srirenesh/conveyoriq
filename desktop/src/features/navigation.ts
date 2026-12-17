import {
  Activity,
  Bot,
  Box,
  Building2,
  Calculator,
  CheckSquare,
  ClipboardList,
  Cog,
  DollarSign,
  Factory,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Layers,
  Package,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  section: 'workspace' | 'engineering' | 'operations' | 'admin';
  phase: number;
}

export const NAVIGATION_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', path: '/', icon: LayoutDashboard, section: 'workspace', phase: 1 },
  { id: 'customers', label: 'Customers', path: '/customers', icon: Building2, section: 'workspace', phase: 2 },
  { id: 'enquiries', label: 'Enquiries', path: '/enquiries', icon: ClipboardList, section: 'workspace', phase: 2 },
  { id: 'projects', label: 'Projects', path: '/projects', icon: FolderKanban, section: 'workspace', phase: 2 },

  { id: 'ai-assistant', label: 'AI Design Assistant', path: '/ai-assistant', icon: Bot, section: 'engineering', phase: 7 },
  { id: 'calculator', label: 'Engineering Calculator', path: '/calculator', icon: Calculator, section: 'engineering', phase: 3 },
  { id: 'cad-studio', label: 'CAD Design Studio', path: '/cad-studio', icon: Box, section: 'engineering', phase: 4 },
  { id: 'catalogue', label: 'Component Catalogue', path: '/catalogue', icon: Layers, section: 'engineering', phase: 5 },
  { id: 'bom', label: 'BOM Management', path: '/bom', icon: FileSpreadsheet, section: 'engineering', phase: 5 },

  { id: 'inventory', label: 'Inventory', path: '/inventory', icon: Package, section: 'operations', phase: 5 },
  { id: 'suppliers', label: 'Suppliers', path: '/suppliers', icon: Truck, section: 'operations', phase: 5 },
  { id: 'costing', label: 'Cost Estimation', path: '/costing', icon: DollarSign, section: 'operations', phase: 6 },
  { id: 'quotations', label: 'Quotations', path: '/quotations', icon: FileText, section: 'operations', phase: 6 },
  { id: 'approvals', label: 'Approvals', path: '/approvals', icon: CheckSquare, section: 'operations', phase: 6 },
  { id: 'production', label: 'Production Management', path: '/production', icon: Factory, section: 'operations', phase: 8 },
  { id: 'reports', label: 'Reports', path: '/reports', icon: Activity, section: 'operations', phase: 8 },

  { id: 'users', label: 'User Management', path: '/users', icon: Users, section: 'admin', phase: 1 },
  { id: 'settings', label: 'Settings', path: '/settings', icon: Cog, section: 'admin', phase: 1 },
];
