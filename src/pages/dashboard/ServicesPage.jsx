import React, { useState } from 'react';
import { Plus, Pencil, Trash2, Clock, DollarSign, X, Briefcase } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/bookingUtils';

const EMPTY_FORM = {
  name: '',
  description: '',
  duration_minutes: 30,
  price: 75,
  is_active: true,
};

export default function ServicesPage() {
  const { tenantServices, addService, updateService, deleteService } = useAuth();
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (srv) => {
    setEditingId(srv.id);
    setForm({
      name: srv.name,
      description: srv.description || '',
      duration_minutes: srv.duration_minutes,
      price: srv.price,
      is_active: srv.is_active,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    if (editingId) {
      const res = await updateService(editingId, form);
      if (res?.error) {
        showToast({ title: 'Update failed', description: res.error, variant: 'error' });
        return;
      }
      showToast({
        title: 'Service updated',
        description: `${form.name} has been saved.`,
        variant: 'success',
      });
    } else {
      const res = await addService(form);
      if (res?.error) {
        showToast({ title: 'Creation failed', description: res.error, variant: 'error' });
        return;
      }
      showToast({
        title: 'Service created',
        description: `${form.name} is now available for booking.`,
        variant: 'success',
      });
    }
    setModalOpen(false);
  };

  const handleToggleActive = async (srv) => {
    const res = await updateService(srv.id, { is_active: !srv.is_active });
    if (res?.error) {
      showToast({ title: 'Toggle failed', description: res.error, variant: 'error' });
      return;
    }
    showToast({
      title: srv.is_active ? 'Service paused' : 'Service activated',
      description: `${srv.name} is now ${srv.is_active ? 'hidden from' : 'visible on'} your public page.`,
      variant: 'info',
    });
  };

  const handleDelete = async (srv) => {
    const res = await deleteService(srv.id);
    if (res?.error) {
      showToast({
        title: 'Cannot delete service',
        description:
          'Services with existing appointments cannot be deleted (ON DELETE RESTRICT). Pause it instead.',
        variant: 'error',
      });
      return;
    }
    showToast({
      title: 'Service deleted',
      description: `${srv.name} removed from catalog.`,
      variant: 'info',
    });
  };

  const activeCount = tenantServices.filter((s) => s.is_active).length;

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#181310]">Service Management</h1>
          <p className="text-sm text-[#62564d] mt-0.5">
            {activeCount} active of {tenantServices.length} total services shown on your public
            booking page.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#b8643c] hover:bg-[#9a4e2b] text-white text-xs font-semibold shadow-sm shadow-[#b8643c]/20 transition-all cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Add New Service
        </button>
      </div>

      {tenantServices.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#d6cbc0] p-12 text-center">
          <Briefcase className="w-10 h-10 text-[#c2b5a8] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#181310]">No services configured yet</p>
          <p className="text-xs text-[#62564d] mt-1">
            Add your first appointment service so customers can pick a duration and book online.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8643c] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create First Service
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {tenantServices.map((srv) => (
            <div
              key={srv.id}
              className={`bg-white rounded-2xl border p-5 flex flex-col justify-between transition-all ${
                srv.is_active
                  ? 'border-[#e6ddd0] shadow-2xs hover:shadow-md'
                  : 'border-[#e6ddd0] bg-[#faf7f2] opacity-75'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-display font-bold text-[#181310] leading-snug">
                    {srv.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(srv)}
                    className={`shrink-0 relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                      srv.is_active ? 'bg-emerald-500' : 'bg-[#d6cbc0]'
                    }`}
                    title={srv.is_active ? 'Active — click to pause' : 'Paused — click to activate'}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        srv.is_active ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-[#62564d] mt-2 leading-relaxed min-h-[36px]">
                  {srv.description || 'No description provided.'}
                </p>

                <div className="mt-4 flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#faf7f2] border border-[#e6ddd0] text-[#3d332c] text-xs font-semibold">
                    <Clock className="w-3.5 h-3.5 text-[#b8643c]" />
                    {srv.duration_minutes} min
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold">
                    <DollarSign className="w-3.5 h-3.5" />
                    {formatCurrency(srv.price).replace('$', '')}
                  </span>
                  <span
                    className={`ml-auto text-[11px] font-semibold ${
                      srv.is_active ? 'text-emerald-600' : 'text-[#8c7e73]'
                    }`}
                  >
                    {srv.is_active ? 'Active' : 'Hidden'}
                  </span>
                </div>
              </div>

              <div className="mt-5 pt-3.5 border-t border-[#f0e8dc] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(srv)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#e6ddd0] hover:bg-[#f3ece1] text-xs font-semibold text-[#3d332c] transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(srv)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200/80 hover:bg-rose-50 text-xs font-semibold text-rose-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Service Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181310]/60 backdrop-blur-xs p-4">
          <div className="animate-fade-up w-full max-w-md bg-white rounded-2xl border border-[#e6ddd0] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#f0e8dc]">
              <h2 className="text-base font-display font-bold text-[#181310]">
                {editingId ? 'Edit Service' : 'Create New Service'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#8c7e73] hover:bg-[#f3ece1]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                  Service Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Signature Silk Blowout"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                  Description
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Brief overview clients see while booking..."
                  className="w-full px-3.5 py-2 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                    Duration (minutes) *
                  </label>
                  <select
                    value={form.duration_minutes}
                    onChange={(e) =>
                      setForm({ ...form, duration_minutes: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30"
                  >
                    {[15, 30, 45, 60, 75, 90, 120].map((m) => (
                      <option key={m} value={m}>
                        {m} minutes
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3d332c] mb-1.5">
                    Price (USD) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="0.01"
                    required
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-[#3d332c] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded border-[#d6cbc0] accent-[#b8643c]"
                />
                Visible on public booking page immediately
              </label>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#e6ddd0] text-xs font-semibold text-[#62564d] hover:bg-[#f3ece1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#b8643c] hover:bg-[#9a4e2b] text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  {editingId ? 'Save Changes' : 'Create Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
