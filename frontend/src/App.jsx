import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Landing from './pages/Landing.jsx';
import Register from './pages/Register.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Profile from './pages/Profile.jsx';
import SymptomChecker from './pages/SymptomChecker.jsx';
import AssessmentResult from './pages/AssessmentResult.jsx';
import PatientAppointments from './pages/PatientAppointments.jsx';
import Notifications from './pages/Notifications.jsx';
import RegisterDoctor from './pages/RegisterDoctor.jsx';
import DoctorDashboard from './pages/doctor/DoctorDashboard.jsx';
import DoctorAppointments from './pages/doctor/DoctorAppointments.jsx';
import DoctorAppointmentDetail from './pages/doctor/DoctorAppointmentDetail.jsx';
import DoctorAvailability from './pages/doctor/DoctorAvailability.jsx';
import DoctorProfile from './pages/doctor/DoctorProfile.jsx';
import DoctorDirectory from './pages/DoctorDirectory.jsx';
import DoctorPublicProfile from './pages/DoctorPublicProfile.jsx';
import Medicines from './pages/Medicines.jsx';
import MedicineDetail from './pages/MedicineDetail.jsx';
import SupportRequests from './pages/support/SupportRequests.jsx';
import SupportThread from './pages/support/SupportThread.jsx';
import SupportQueue from './pages/support/SupportQueue.jsx';
import AdminOverview from './pages/admin/AdminOverview.jsx';
import AdminUsers from './pages/admin/AdminUsers.jsx';
import AdminDoctors from './pages/admin/AdminDoctors.jsx';
import AdminAppointments from './pages/admin/AdminAppointments.jsx';
import AdminCatalogue from './pages/admin/AdminCatalogue.jsx';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/register" element={<Register />} />
        <Route path="/register/doctor" element={<RegisterDoctor />} />
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<ProtectedRoute role="patient"><Dashboard /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute role="patient"><Profile /></ProtectedRoute>} />
        <Route path="/symptom-checker" element={<ProtectedRoute role="patient"><SymptomChecker /></ProtectedRoute>} />
        <Route path="/symptom-checker/results/:id" element={<ProtectedRoute role="patient"><AssessmentResult /></ProtectedRoute>} />
        <Route path="/appointments" element={<ProtectedRoute role="patient"><PatientAppointments /></ProtectedRoute>} />
        <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
        <Route path="/doctor/dashboard" element={<ProtectedRoute role="doctor"><DoctorDashboard /></ProtectedRoute>} />
        <Route path="/doctor/appointments" element={<ProtectedRoute role="doctor"><DoctorAppointments /></ProtectedRoute>} />
        <Route path="/doctor/appointments/:id" element={<ProtectedRoute role="doctor"><DoctorAppointmentDetail /></ProtectedRoute>} />
        <Route path="/doctor/availability" element={<ProtectedRoute role="doctor"><DoctorAvailability /></ProtectedRoute>} />
        <Route path="/doctor/profile" element={<ProtectedRoute role="doctor"><DoctorProfile /></ProtectedRoute>} />
        <Route path="/doctors" element={<ProtectedRoute role="patient"><DoctorDirectory /></ProtectedRoute>} />
        <Route path="/doctors/:id" element={<ProtectedRoute role="patient"><DoctorPublicProfile /></ProtectedRoute>} />
        <Route path="/medicines" element={<ProtectedRoute><Medicines /></ProtectedRoute>} />
        <Route path="/medicines/:id" element={<ProtectedRoute><MedicineDetail /></ProtectedRoute>} />
        <Route path="/support" element={<ProtectedRoute role="patient"><SupportRequests /></ProtectedRoute>} />
        <Route path="/support/:id" element={<ProtectedRoute role="patient"><SupportThread /></ProtectedRoute>} />
        <Route path="/agent" element={<ProtectedRoute role="support_agent"><SupportQueue /></ProtectedRoute>} />
        <Route path="/agent/requests/:id" element={<ProtectedRoute role="support_agent"><SupportThread /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute role="admin"><AdminOverview /></ProtectedRoute>} />
        <Route path="/admin/users" element={<ProtectedRoute role="admin"><AdminUsers /></ProtectedRoute>} />
        <Route path="/admin/doctors" element={<ProtectedRoute role="admin"><AdminDoctors /></ProtectedRoute>} />
        <Route path="/admin/appointments" element={<ProtectedRoute role="admin"><AdminAppointments /></ProtectedRoute>} />
        <Route path="/admin/support" element={<ProtectedRoute role="admin"><SupportQueue /></ProtectedRoute>} />
        <Route path="/admin/support/:id" element={<ProtectedRoute role="admin"><SupportThread /></ProtectedRoute>} />
        <Route path="/admin/catalogue" element={<ProtectedRoute role="admin"><AdminCatalogue /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
