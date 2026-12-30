import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import HomePage from './pages/HomePage';
import ProteinPage from './pages/ProteinPage';
import ExplorePage from './pages/ExplorePage';
import BatchPage from './pages/BatchPage';
import AboutPage from './pages/AboutPage';

export default function App() {
  return (
    <HashRouter>
      <div className="app-shell">
        <Navbar />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/protein/:uniprot" element={<ProteinPage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/batch" element={<BatchPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <Footer />
      </div>
    </HashRouter>
  );
}
