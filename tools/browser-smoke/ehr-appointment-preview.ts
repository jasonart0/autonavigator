import '@angular/compiler';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { EhrNavigatorComponent, createEhrNavigator, provideAutoNavigator } from 'auto-navigator';

document.body.insertAdjacentHTML('beforeend', `<patient-content>
  <div class="patient-nav"><a role="tab" aria-selected="false">Appointments</a></div>
  <rpt-appointments hidden><button type="button" id="btn_add_patient_appointment">Add</button></rpt-appointments>
</patient-content><output id="submissions">0</output>`);
const chart = document.querySelector('patient-content')!;
const tab = chart.querySelector('[role="tab"]')!;
const list = chart.querySelector<HTMLElement>('rpt-appointments')!;
tab.addEventListener('click', () => {
  tab.setAttribute('aria-selected', 'true');
  list.hidden = false;
});
list.querySelector('button')!.addEventListener('click', () => {
  document.body.insertAdjacentHTML('beforeend', `<ngb-modal-window><appointment-popup>
    <h4 class="mx-modal-title">New Appointment</h4>
    <form>
      <label>Date <input formcontrolname="dpAppDate" /></label>
      <label>Location <select formcontrolname="cmbLocation"><option value="">Choose</option>
        <option value="test-clinic">Test Clinic</option></select></label>
      <label>Provider <select formcontrolname="cmbProvider"><option value="">Choose</option></select></label>
      <label>Duration <select formcontrolname="cmbDuration"><option value="15">15 min</option></select></label>
      <button type="submit">Save</button>
    </form>
  </appointment-popup></ngb-modal-window>`);
  const popup = document.querySelector('appointment-popup')!;
  const provider = popup.querySelector('select[formcontrolname="cmbProvider"]')!;
  const duration = popup.querySelector('select[formcontrolname="cmbDuration"]')!;
  popup.querySelector('select[formcontrolname="cmbLocation"]')!.addEventListener('change', () => {
    setTimeout(() => { provider.innerHTML = '<option value="">Choose</option><option value="test-provider">Test Provider</option>'; }, 50);
  });
  provider.addEventListener('change', () => {
    setTimeout(() => { duration.innerHTML = '<option value="15">15 min</option><option value="30">30 min</option>'; }, 50);
  });
  popup.querySelector('form')!.addEventListener('submit', (event) => {
    event.preventDefault();
    document.querySelector('#submissions')!.textContent = '1';
  });
});

@Component({
  selector: 'browser-smoke',
  imports: [EhrNavigatorComponent],
  template: '<ehr-navigator [voice]="false" />',
})
class AppointmentFixture {}

void bootstrapApplication(AppointmentFixture, { providers: [provideAutoNavigator(createEhrNavigator({
  document, applicationName: 'EHR fixture', discover: false, voice: false,
  isAuthenticated: () => true, hasPermission: (permission) => permission === 'scheduler_edit',
}))] });
